import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { BookingLifecycleService } from '../../src/modules/scheduling/booking-lifecycle.service.js';
import { SchedulingEventPublisher } from '../../src/modules/scheduling/scheduling.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_cancel_reschedule [layer=be] — the MANDATORY concurrency races (tech.md §Test
// Charter → Failure modes). REAL parallel transactions, no mocks.
//
//   1. edge1_reschedule_race_atomic — X reschedules INTO Y's window while a concurrent
//      txn also targets it; the EXCLUDE guarantees at most one occupant; the losing
//      reschedule fails and X is left ENTIRELY unchanged (no half-moved state).
//   2. reschedule_vs_new_booking_race — a reschedule into window W races a fresh INSERT
//      into W on the same resource ⇒ exactly one wins; the other 409s (shared §M+3.1 space).
//   3. concurrent_double_cancel — two simultaneous cancels on the same booked booking ⇒
//      exactly one applies the fee + audit; the other is a no-op. NO double fee.
//
// The service uses its OWN Drizzle pool (DB_POOL_MAX) so the operations truly race.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: BookingLifecycleService;
let events: SchedulingEventPublisher;

let motherId: string;
let serviceId: string; // price 6000 ⇒ fee 3000

const SERVICE_PRICE = 6000;

const createdUserIds = new Set<string>();
const createdServiceIds = new Set<string>();
const createdProviderIds = new Set<string>();
const createdRoomIds = new Set<string>();
const createdBookingIds = new Set<string>();

const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });

const HOUR = 60 * 60 * 1000;

interface MappedLike {
  getStatus?: () => number;
  getResponse?: () => unknown;
  code?: string;
  message?: string;
}

/** Postgres SQLSTATEs where the DB aborts a contending txn (loser committed nothing). */
const CONTENTION_SQLSTATES = new Set(['40P01', '40001']);

/** A DB-contention loser that is NOT the mapped 409 (deadlock/serialization/pool). */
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
    /deadlock|could not serialize|serialization failure|connection|timeout|too many clients|max.*connection|pool/.test(msg)
  );
}

/** A reschedule race loser MUST be the mapped 409 slot_unavailable OR a tolerated abort. */
function assertWellFormedRescheduleLoser(reason: unknown): void {
  const r = reason as MappedLike;
  if (typeof r?.getStatus === 'function') {
    expect(r.getStatus!()).toBe(409);
    expect(r.getResponse!()).toMatchObject({ code: 'slot_unavailable' });
    return;
  }
  if (isToleratedContentionError(reason)) return;
  throw new Error(
    `reschedule race loser was neither the mapped 409 nor a tolerated contention error: ${String(
      (reason as { stack?: string })?.stack ?? reason,
    )}`,
  );
}

async function seedMother(): Promise<string> {
  const email = `cxlrace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  return id;
}

async function seedService(): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.services (name, category, default_duration_min, price_gel, active)
    values (${'svc ' + Math.random().toString(36).slice(2, 7)}, 'hair', 60, ${SERVICE_PRICE}, true) returning id`;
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

async function seedBooking(opts: {
  provider: string;
  room: string;
  status?: string;
  hoursAhead: number;
}): Promise<{ id: string; startAt: Date; endAt: Date }> {
  const start = new Date(Date.now() + opts.hoursAhead * HOUR);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const [row] = await sql<{ id: string }[]>`
    insert into public.bookings
      (mother_id, service_id, provider_id, room_id, type, status, start_at, end_at)
    values (${motherId}, ${serviceId}, ${opts.provider}, ${opts.room}, 'appointment',
            ${opts.status ?? 'booked'}, ${start.toISOString()}, ${end.toISOString()})
    returning id`;
  createdBookingIds.add(row!.id);
  return { id: row!.id, startAt: start, endAt: end };
}

async function bookingRow(id: string) {
  const [row] = await sql<{ status: string; cancellation_fee_gel: string | null; start_at: string }[]>`
    select status, cancellation_fee_gel, start_at from public.bookings where id = ${id}`;
  return row!;
}

beforeAll(async () => {
  sql = makeSql(6); // several connections so the parallel ops actually contend
  const db = createDbClient();
  events = new SchedulingEventPublisher();
  vi.spyOn(events, 'publishCancelled').mockImplementation(() => undefined);
  svc = new BookingLifecycleService(db, events);
  motherId = await seedMother();
  serviceId = await seedService();
}, 60_000);

afterAll(async () => {
  if (createdProviderIds.size) {
    await sql`delete from public.audit_log where entity='bookings' and entity_id in (select id from public.bookings where provider_id in ${sql([...createdProviderIds])})`;
    await sql`delete from public.bookings where provider_id in ${sql([...createdProviderIds])}`;
    await sql`delete from public.providers where id in ${sql([...createdProviderIds])}`;
  }
  if (createdBookingIds.size) {
    const ids = [...createdBookingIds];
    await sql`delete from public.audit_log where entity='bookings' and entity_id in ${sql(ids)}`;
    await sql`delete from public.bookings where id in ${sql(ids)}`;
  }
  if (createdRoomIds.size) await sql`delete from public.rooms where id in ${sql([...createdRoomIds])}`;
  if (createdServiceIds.size) await sql`delete from public.services where id in ${sql([...createdServiceIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('us_cancel_reschedule — concurrency (real parallel txns)', () => {
  it('edge1_reschedule_race_atomic ⇒ two reschedules onto ONE window: one wins, loser unchanged', async () => {
    // A single contested target window on provider P / room R (currently empty).
    const p = await seedProvider();
    const r = await seedRoom();
    const targetStart = new Date(Date.now() + 50 * HOUR);
    const targetEnd = new Date(targetStart.getTime() + 60 * 60 * 1000);

    // Two bookings X1, X2 each on a DISTINCT provider+room, both trying to move onto (P,R,W).
    const x1 = await seedBooking({ provider: await seedProvider(), room: await seedRoom(), hoursAhead: 10 });
    const x2 = await seedBooking({ provider: await seedProvider(), room: await seedRoom(), hoursAhead: 12 });

    const move = (id: string) =>
      svc.rescheduleBooking(
        id,
        { startAt: targetStart.toISOString(), endAt: targetEnd.toISOString(), providerId: p, roomId: r },
        motherPrincipal(motherId),
      );

    const results = await Promise.allSettled([move(x1.id), move(x2.id)]);
    const fulfilled = results.filter((res) => res.status === 'fulfilled');
    const rejected = results.filter((res): res is PromiseRejectedResult => res.status === 'rejected');

    // EXACTLY one reschedule commits onto the contested window.
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    assertWellFormedRescheduleLoser(rejected[0]!.reason);

    // The DB is the authority: exactly ONE booked row occupies (P,R) on the window.
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings
      where provider_id = ${p} and room_id = ${r} and status = 'booked'`;
    expect(n).toBe(1);

    // EDGE-1 — the LOSER is left entirely unchanged: it still occupies its ORIGINAL
    // window (never half-moved onto the contested target).
    const winnerId = (fulfilled[0] as PromiseFulfilledResult<{ id: string }>).value.id;
    const loser = winnerId === x1.id ? x2 : x1;
    const loserRow = await bookingRow(loser.id);
    expect(new Date(loserRow.start_at).getTime()).toBe(loser.startAt.getTime());
    expect(loserRow.status).toBe('booked');
  }, 90_000);

  it('reschedule_vs_new_booking_race ⇒ reschedule into W vs fresh INSERT into W: one wins', async () => {
    const p = await seedProvider();
    const r = await seedRoom();
    const w = new Date(Date.now() + 60 * HOUR);
    const wEnd = new Date(w.getTime() + 60 * 60 * 1000);

    // X sits elsewhere and will reschedule ONTO (P,R,W).
    const x = await seedBooking({ provider: await seedProvider(), room: await seedRoom(), hoursAhead: 14 });

    const reschedule = () =>
      svc.rescheduleBooking(
        x.id,
        { startAt: w.toISOString(), endAt: wEnd.toISOString(), providerId: p, roomId: r },
        motherPrincipal(motherId),
      );

    // A concurrent RAW insert into the exact same window on (P,R) — the "fresh booking".
    const freshInsert = async () => {
      const [row] = await sql<{ id: string }[]>`
        insert into public.bookings
          (mother_id, service_id, provider_id, room_id, type, status, start_at, end_at)
        values (${motherId}, ${serviceId}, ${p}, ${r}, 'appointment', 'booked',
                ${w.toISOString()}, ${wEnd.toISOString()})
        returning id`;
      createdBookingIds.add(row!.id);
      return row!.id;
    };

    const results = await Promise.allSettled([reschedule(), freshInsert()]);
    const fulfilled = results.filter((res) => res.status === 'fulfilled');

    // Exactly one of {reschedule, fresh insert} lands on (P,R,W).
    expect(fulfilled).toHaveLength(1);
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings
      where provider_id = ${p} and room_id = ${r} and status = 'booked'`;
    expect(n).toBe(1);

    // If the reschedule lost, X must still be on its original window (unchanged).
    const rescheduleWon = results[0]!.status === 'fulfilled';
    if (!rescheduleWon) {
      const xRow = await bookingRow(x.id);
      expect(new Date(xRow.start_at).getTime()).toBe(x.startAt.getTime());
    }
  }, 90_000);

  it('concurrent_double_cancel ⇒ two cancels on ONE booked booking: exactly one fee, one audit', async () => {
    // A single booked booking within 24h (so a cancel would incur the fee).
    const b = await seedBooking({ provider: await seedProvider(), room: await seedRoom(), hoursAhead: 3 });

    const results = await Promise.allSettled([
      svc.cancelBooking(b.id, motherPrincipal(motherId)),
      svc.cancelBooking(b.id, motherPrincipal(motherId)),
    ]);

    // Both calls resolve (no 500); one is 'cancelled', the other 'already_cancelled'
    // (or, under a rare deadlock, one may reject — the DB still applied only one fee).
    const values = results
      .filter((res): res is PromiseFulfilledResult<{ status: string; cancellationFeeGel: number | null }> => res.status === 'fulfilled')
      .map((res) => res.value);
    for (const res of results) {
      if (res.status === 'rejected') expect(isToleratedContentionError(res.reason)).toBe(true);
    }
    const applied = values.filter((v) => v.status === 'cancelled');
    // At most ONE call transitions booked→cancelled (no double fee).
    expect(applied.length).toBeLessThanOrEqual(1);

    // DB truth: exactly ONE booking.cancelled state-change audit row, and the fee is
    // recorded exactly once (3000, never doubled).
    const audit = await sql<{ action: string }[]>`
      select action from public.audit_log where entity='bookings' and entity_id = ${b.id}`;
    expect(audit.filter((a) => a.action === 'booking.cancelled')).toHaveLength(1);
    const row = await bookingRow(b.id);
    expect(row.status).toBe('cancelled');
    expect(Number(row.cancellation_fee_gel)).toBe(3000);
  }, 90_000);
});
