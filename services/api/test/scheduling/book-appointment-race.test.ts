import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { BookingsService } from '../../src/modules/scheduling/bookings.service.js';
import { SchedulingEventPublisher } from '../../src/modules/scheduling/scheduling.events.js';
import type { CreateBookingRequest } from '../../src/modules/scheduling/dto/booking.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_book_appointment [layer=be] — the MANDATORY §M+3.1 no-double-book golden race
// (tech.md §Test Charter, EDGE-1, AC-2). REAL parallel transactions, no mocks.
//
// N mothers fire "book this window" SIMULTANEOUSLY on the SAME provider (or the SAME
// room) for OVERLAPPING windows. The invariant: EXACTLY ONE booked row commits; every
// loser is rejected by the DB EXCLUDE constraint (exclusion_violation 23P01) → the
// AC-2 409 slot_unavailable — NOT app logic, NOT a 500. Afterward exactly one booked
// row exists on the contested window; the losers created none.
//
// The service uses its OWN Drizzle pool (DB_POOL_MAX) so the N inserts truly race.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: BookingsService;
let events: SchedulingEventPublisher;

const createdUserIds = new Set<string>();
const createdServiceIds = new Set<string>();
const createdProviderIds = new Set<string>();
const createdRoomIds = new Set<string>();

let serviceId: string;

const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });

const HOUR = 60 * 60 * 1000;

async function seedMother(): Promise<string> {
  const email = `bkrace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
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

async function bookedCount(where: { providerId?: string; roomId?: string }): Promise<number> {
  if (where.providerId) {
    const rows = await sql`select count(*)::int as n from public.bookings
      where provider_id = ${where.providerId} and status = 'booked'`;
    return rows[0]!.n as number;
  }
  const rows = await sql`select count(*)::int as n from public.bookings
    where room_id = ${where.roomId!} and status = 'booked'`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  // several concurrent connections so the parallel inserts actually contend.
  sql = makeSql(6);
  const db = createDbClient();
  events = new SchedulingEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new BookingsService(db, events);
  serviceId = await seedService();
}, 60_000);

afterAll(async () => {
  const provs = [...createdProviderIds];
  const rms = [...createdRoomIds];
  if (provs.length || rms.length) {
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
  }
  if (provs.length) await sql`delete from public.providers where id in ${sql(provs)}`;
  if (rms.length) await sql`delete from public.rooms where id in ${sql(rms)}`;
  if (createdServiceIds.size) await sql`delete from public.services where id in ${sql([...createdServiceIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('§M+3.1 no-double-book golden race (EDGE-1, AC-2) — real parallel txns', () => {
  it('edge1_provider_race: N overlapping bookings on ONE provider ⇒ exactly one wins', async () => {
    const provider = await seedProvider();
    const N = 8;
    // Each attempt uses a DISTINCT room (so the ROOM constraint cannot be the one
    // that fires) — this isolates the PROVIDER constraint as the sole arbiter.
    const rooms = await Promise.all(Array.from({ length: N }, () => seedRoom()));
    const mothers = await Promise.all(Array.from({ length: N }, () => seedMother()));

    // One overlapping window for all attempts.
    const start = new Date(Date.now() + 48 * HOUR);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const attempt = (i: number) =>
      svc.createBooking(
        {
          serviceId,
          providerId: provider,
          roomId: rooms[i]!,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        } as CreateBookingRequest,
        motherPrincipal(mothers[i]!),
      );

    // Fire ALL simultaneously (fan out, then await) — not a serial loop.
    const results = await Promise.allSettled(Array.from({ length: N }, (_, i) => attempt(i)));

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    // EXACTLY ONE commit; the rest are the AC-2 409, none a 500.
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(N - 1);
    for (const r of rejected) {
      // ConflictException(409) carrying code:'slot_unavailable' (not a raw 500).
      expect(r.reason?.getStatus?.()).toBe(409);
      expect(r.reason?.getResponse?.()).toMatchObject({
        code: 'slot_unavailable',
        conflictOn: 'provider',
      });
    }

    // The DB is the authority: exactly ONE booked row on the contested provider.
    expect(await bookedCount({ providerId: provider })).toBe(1);
  }, 90_000);

  it('room_race: N overlapping bookings on ONE room ⇒ exactly one wins (2nd constraint)', async () => {
    const room = await seedRoom();
    const N = 8;
    // Distinct providers so ONLY the ROOM constraint can fire.
    const provs = await Promise.all(Array.from({ length: N }, () => seedProvider()));
    const mothers = await Promise.all(Array.from({ length: N }, () => seedMother()));

    const start = new Date(Date.now() + 72 * HOUR);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const attempt = (i: number) =>
      svc.createBooking(
        {
          serviceId,
          providerId: provs[i]!,
          roomId: room,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        } as CreateBookingRequest,
        motherPrincipal(mothers[i]!),
      );

    const results = await Promise.allSettled(Array.from({ length: N }, (_, i) => attempt(i)));
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(N - 1);
    for (const r of rejected) {
      expect(r.reason?.getStatus?.()).toBe(409);
      expect(r.reason?.getResponse?.()).toMatchObject({
        code: 'slot_unavailable',
        conflictOn: 'room',
      });
    }
    expect(await bookedCount({ roomId: room })).toBe(1);
  }, 90_000);

  it('loser_leaves_no_trace: two concurrent identical bookings ⇒ one row, loser gets 409', async () => {
    const provider = await seedProvider();
    const r1 = await seedRoom();
    const r2 = await seedRoom();
    const m1 = await seedMother();
    const m2 = await seedMother();
    const start = new Date(Date.now() + 96 * HOUR);
    const end = new Date(start.getTime() + 60 * 60 * 1000);

    const results = await Promise.allSettled([
      svc.createBooking(
        { serviceId, providerId: provider, roomId: r1, startAt: start.toISOString(), endAt: end.toISOString() } as CreateBookingRequest,
        motherPrincipal(m1),
      ),
      svc.createBooking(
        { serviceId, providerId: provider, roomId: r2, startAt: start.toISOString(), endAt: end.toISOString() } as CreateBookingRequest,
        motherPrincipal(m2),
      ),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason?.getResponse?.()).toMatchObject({ code: 'slot_unavailable' });
    // The loser created NO row: exactly one booked row on the provider.
    expect(await bookedCount({ providerId: provider })).toBe(1);
  }, 90_000);

  it('self_double_submit: same mother double-submits the same window ⇒ at most one row', async () => {
    const mother = await seedMother();
    const provider = await seedProvider();
    const r1 = await seedRoom();
    const r2 = await seedRoom();
    const start = new Date(Date.now() + 120 * HOUR);
    const end = new Date(start.getTime() + 60 * 60 * 1000);

    const results = await Promise.allSettled([
      svc.createBooking(
        { serviceId, providerId: provider, roomId: r1, startAt: start.toISOString(), endAt: end.toISOString() } as CreateBookingRequest,
        motherPrincipal(mother),
      ),
      svc.createBooking(
        { serviceId, providerId: provider, roomId: r2, startAt: start.toISOString(), endAt: end.toISOString() } as CreateBookingRequest,
        motherPrincipal(mother),
      ),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled.length).toBe(1); // the EXCLUDE is the backstop even for one client
    expect(await bookedCount({ providerId: provider })).toBe(1);
  }, 90_000);

  it('race_repeated_rounds: the single-winner invariant holds across interleavings', async () => {
    for (let round = 0; round < 3; round++) {
      const provider = await seedProvider();
      const rooms = await Promise.all(Array.from({ length: 5 }, () => seedRoom()));
      const mothers = await Promise.all(Array.from({ length: 5 }, () => seedMother()));
      const start = new Date(Date.now() + (150 + round * 24) * HOUR);
      const end = new Date(start.getTime() + 60 * 60 * 1000);
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, (_, i) =>
          svc.createBooking(
            { serviceId, providerId: provider, roomId: rooms[i]!, startAt: start.toISOString(), endAt: end.toISOString() } as CreateBookingRequest,
            motherPrincipal(mothers[i]!),
          ),
        ),
      );
      // No 500s: every rejection is the defined 409.
      for (const r of results) {
        if (r.status === 'rejected') expect(r.reason?.getStatus?.()).toBe(409);
      }
      expect(await bookedCount({ providerId: provider })).toBe(1);
    }
  }, 120_000);
});
