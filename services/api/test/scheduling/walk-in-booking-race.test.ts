import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { BookingsService } from '../../src/modules/scheduling/bookings.service.js';
import { WalkInService } from '../../src/modules/scheduling/walk-in.service.js';
import { SchedulingEventPublisher } from '../../src/modules/scheduling/scheduling.events.js';
import type { CreateBookingRequest } from '../../src/modules/scheduling/dto/booking.dto.js';
import type { CreateWalkInRequest } from '../../src/modules/scheduling/dto/walk-in.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_walk_in_booking [layer=be] — the MANDATORY §M+3.1 golden race (tech.md §Test
// Charter, EDGE-1, AC-2). REAL parallel transactions, no mocks.
//
// The load-bearing guarantee: a walk-in and an appointment SHARE ONE constraint space.
// The SAME two EXCLUDE constraints on public.bookings (bookings_no_provider_overlap,
// bookings_no_room_overlap) — partial on status IN ('booked','in_progress','done') —
// let EXACTLY ONE of (walk-in, appointment) commit on a contested provider/room/window,
// regardless of `type`. This test drives BOTH services (BookingsService for the
// appointment, WalkInService for the walk-in) against the SAME DB and proves:
//
//   1. CROSS-TYPE provider race: an appointment (status='booked') and a walk-in
//      (status='in_progress') race on the SAME provider/window ⇒ exactly one commits.
//   2. WALK-IN vs WALK-IN room race: two walk-ins race on the SAME room ⇒ one commits.
//   3. Loser leaves no trace: exactly one active row on the contested resource/window.
//
// The winner's `type` is nondeterministic (either could win) — the invariant is the
// COUNT, not who wins. Losers surface as the mapped AC-2 409 slot_unavailable OR a
// tolerated DB-contention abort (deadlock/serialization/pool) in which the DB STILL
// refused the double-book (same classification the us_book_appointment race uses).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let bookings: BookingsService;
let walkIn: WalkInService;
let events: SchedulingEventPublisher;

const createdUserIds = new Set<string>();
const createdServiceIds = new Set<string>();
const createdProviderIds = new Set<string>();
const createdRoomIds = new Set<string>();

let serviceId: string;
let operatorId: string;

const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });
const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

const HOUR = 60 * 60 * 1000;

// --- loser-error classification (mirrors book-appointment-race.test.ts) ----------
interface MappedLike {
  getStatus?: () => number;
  getResponse?: () => unknown;
  code?: string;
  message?: string;
}
const CONTENTION_SQLSTATES = new Set(['40P01', '40001']);
function isToleratedContentionError(reason: unknown): boolean {
  const r = reason as MappedLike;
  if (typeof r?.getStatus === 'function') return false;
  const code = String(r?.code ?? '');
  const msg = String(r?.message ?? '').toLowerCase();
  return (
    CONTENTION_SQLSTATES.has(code) ||
    code === 'CONNECTION_ENDED' ||
    code === 'CONNECTION_DESTROYED' ||
    code === 'CONNECTION_CLOSED' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    /deadlock|could not serialize|serialization failure|connection|timeout|too many clients|max.*connection|pool/.test(
      msg,
    )
  );
}
/** Assert a race loser is the mapped AC-2 409 OR a tolerated DB-contention abort. */
function assertWellFormedLoser(reason: unknown, expectedConflictOn?: 'provider' | 'room'): boolean {
  const r = reason as MappedLike;
  if (typeof r?.getStatus === 'function') {
    expect(r.getStatus!()).toBe(409);
    const body = r.getResponse!() as { code?: string; conflictOn?: string };
    expect(body).toMatchObject({ code: 'slot_unavailable' });
    if (expectedConflictOn) expect(body.conflictOn).toBe(expectedConflictOn);
    return true;
  }
  if (isToleratedContentionError(reason)) return false;
  throw new Error(
    `race loser was neither the mapped 409 nor a tolerated DB-contention error: ${String(
      (reason as { stack?: string })?.stack ?? reason,
    )}`,
  );
}

async function seedMother(): Promise<string> {
  const email = `wirace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  return id;
}
async function seedOperator(): Promise<string> {
  const email = `wiraceop_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  await sql`update public.users set role = 'reception_admin' where id = ${id}`;
  return id;
}
async function seedService(): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.services (name, category, default_duration_min, price_gel, active)
    values (${'svc ' + Math.random().toString(36).slice(2, 7)}, 'hair', 60, 5000, true) returning id`;
  createdServiceIds.add(row!.id);
  return row!.id;
}
async function seedProvider(): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.providers (name, category, active)
    values (${'prov ' + Math.random().toString(36).slice(2, 7)}, 'hair', true) returning id`;
  createdProviderIds.add(row!.id);
  return row!.id;
}
async function seedRoom(): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.rooms (name, active)
    values (${'room ' + Math.random().toString(36).slice(2, 7)}, true) returning id`;
  createdRoomIds.add(row!.id);
  return row!.id;
}

/** Count ACTIVE (non-terminal) rows on a contested provider/room — the golden invariant. */
async function activeCount(where: { providerId?: string; roomId?: string }): Promise<number> {
  if (where.providerId) {
    const rows = await sql`select count(*)::int as n from public.bookings
      where provider_id = ${where.providerId} and status in ('booked','in_progress','done')`;
    return rows[0]!.n as number;
  }
  const rows = await sql`select count(*)::int as n from public.bookings
    where room_id = ${where.roomId!} and status in ('booked','in_progress','done')`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(6);
  const db = createDbClient();
  events = new SchedulingEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  bookings = new BookingsService(db, events);
  walkIn = new WalkInService(db, events);
  serviceId = await seedService();
  operatorId = await seedOperator();
}, 60_000);

afterAll(async () => {
  const provs = [...createdProviderIds];
  const rms = [...createdRoomIds];
  const rows = provs.length
    ? await sql`select id from public.bookings where provider_id in ${sql(provs)}`
    : ([] as { id: string }[]);
  const rows2 = rms.length
    ? await sql`select id from public.bookings where room_id in ${sql(rms)}`
    : ([] as { id: string }[]);
  const ids = [...new Set([...rows.map((r) => r.id as string), ...rows2.map((r) => r.id as string)])];
  if (ids.length) {
    await sql`delete from public.audit_log where entity = 'bookings' and entity_id in ${sql(ids)}`;
    await sql`delete from public.bookings where id in ${sql(ids)}`;
  }
  if (provs.length) await sql`delete from public.providers where id in ${sql(provs)}`;
  if (rms.length) await sql`delete from public.rooms where id in ${sql(rms)}`;
  if (createdServiceIds.size) await sql`delete from public.services where id in ${sql([...createdServiceIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('§M+3.1 walk-in shares one constraint space with appointments — real parallel txns', () => {
  it('edge1_cross_type_provider_race: appointment vs walk-in on ONE provider ⇒ exactly one commits', async () => {
    const provider = await seedProvider();
    // Distinct rooms so ONLY the provider constraint can arbitrate.
    const rAppt = await seedRoom();
    const rWalk = await seedRoom();
    const mother = await seedMother(); // owner of the appointment (self-book)
    const walkMother = await seedMother(); // the walk-in's mother

    const start = new Date(Date.now() + 24 * HOUR); // >1h lead so the appointment is valid
    const end = new Date(start.getTime() + HOUR);

    const apptAttempt = bookings.createBooking(
      {
        serviceId,
        providerId: provider,
        roomId: rAppt,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      } as CreateBookingRequest,
      motherPrincipal(mother),
    );
    const walkAttempt = walkIn.createWalkIn(
      {
        motherId: walkMother,
        serviceId,
        providerId: provider,
        roomId: rWalk,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      } as CreateWalkInRequest,
      operatorPrincipal(operatorId),
    );

    const results = await Promise.allSettled([apptAttempt, walkAttempt]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    // EXACTLY ONE of (appointment, walk-in) commits — one shared constraint space.
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    assertWellFormedLoser(rejected[0]!.reason, 'provider');
    // The DB is the authority: exactly one active row on the contested provider.
    expect(await activeCount({ providerId: provider })).toBe(1);
  }, 90_000);

  it('walkin_vs_walkin_room_race: two walk-ins on ONE room ⇒ exactly one commits (2nd constraint)', async () => {
    const room = await seedRoom();
    const N = 6;
    // Distinct providers so ONLY the room constraint can fire.
    const provs = await Promise.all(Array.from({ length: N }, () => seedProvider()));
    const mothers = await Promise.all(Array.from({ length: N }, () => seedMother()));

    const start = new Date(Date.now() + 30 * 60 * 1000); // ~now-ish; walk-ins have no lead
    const end = new Date(start.getTime() + HOUR);
    const attempt = (i: number) =>
      walkIn.createWalkIn(
        {
          motherId: mothers[i]!,
          serviceId,
          providerId: provs[i]!,
          roomId: room,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        } as CreateWalkInRequest,
        operatorPrincipal(operatorId),
      );

    const results = await Promise.allSettled(Array.from({ length: N }, (_, i) => attempt(i)));
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(N - 1);
    for (const r of rejected) assertWellFormedLoser(r.reason, 'room');
    expect(await activeCount({ roomId: room })).toBe(1);
  }, 120_000);

  it('loser_leaves_no_trace: cross-type race ⇒ one active row, loser created none', async () => {
    const provider = await seedProvider();
    const rAppt = await seedRoom();
    const rWalk = await seedRoom();
    const mother = await seedMother();
    const walkMother = await seedMother();
    const start = new Date(Date.now() + 48 * HOUR);
    const end = new Date(start.getTime() + HOUR);

    const results = await Promise.allSettled([
      bookings.createBooking(
        { serviceId, providerId: provider, roomId: rAppt, startAt: start.toISOString(), endAt: end.toISOString() } as CreateBookingRequest,
        motherPrincipal(mother),
      ),
      walkIn.createWalkIn(
        { motherId: walkMother, serviceId, providerId: provider, roomId: rWalk, startAt: start.toISOString(), endAt: end.toISOString() } as CreateWalkInRequest,
        operatorPrincipal(operatorId),
      ),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    assertWellFormedLoser(rejected[0]!.reason);
    // Loser left no trace — exactly one active row on the provider, across BOTH types.
    expect(await activeCount({ providerId: provider })).toBe(1);
  }, 90_000);
});
