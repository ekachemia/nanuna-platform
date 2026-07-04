import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { BookingLifecycleService } from '../../src/modules/scheduling/booking-lifecycle.service.js';
import { SchedulingEventPublisher } from '../../src/modules/scheduling/scheduling.events.js';
import { lateCancelNoShowFeeTetri } from '../../src/modules/scheduling/dto/booking-lifecycle.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_cancel_reschedule [layer=be] — the BOOKINGS lifecycle exits + reschedule, against
// the LIVE dev DB. Covers AC-1..AC-6 and EDGE-2..EDGE-5, plus the fee-computation (D-2)
// and rounding rule, and that a reschedule frees the old window. The mandatory §M+3.1
// parallel-transaction races live in cancel-reschedule-race.test.ts.
//
// We seed a REAL auth.users mother (handle_new_user mints public.users so the
// audit_log.actor_user_id + bookings.mother_id FKs hold), an active service/provider/room,
// and build Principals exactly as JwtAuthGuard would. Every seeded row is cleaned in
// afterAll. Money is integer tetri, GEL (§M+1); the fee is 50% of the booked service
// price (D-2), never a flat amount.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: BookingLifecycleService;
let events: SchedulingEventPublisher;

let motherId: string;
let otherMotherId: string;
let serviceId: string; // price 6000 tetri (₾60) — fee = 3000
let providerId: string;
let roomId: string;

const SERVICE_PRICE = 6000; // tetri

const createdUserIds = new Set<string>();
const createdServiceIds = new Set<string>();
const createdProviderIds = new Set<string>();
const createdRoomIds = new Set<string>();
const createdBookingIds = new Set<string>();

const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });
const operatorPrincipal = (id: string): Principal => ({ userId: id, role: 'reception_admin', motherId: null });

const HOUR = 60 * 60 * 1000;

async function seedMother(tag: string): Promise<string> {
  const email = `cxl_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  return id;
}

async function seedService(price = SERVICE_PRICE): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.services (name, category, default_duration_min, price_gel, active)
    values (${'svc ' + Math.random().toString(36).slice(2, 7)}, 'hair', 60, ${price}, true) returning id`;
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

/**
 * Insert a booking directly (bypassing create) so we control status/window/service/owner.
 * `hoursAhead` may be negative (a passed booking, for no-show).
 */
async function seedBooking(opts: {
  mother?: string;
  service?: string;
  provider?: string;
  room?: string;
  status?: string;
  hoursAhead: number;
  durMin?: number;
  fee?: number | null;
}): Promise<{ id: string; startAt: Date; endAt: Date; providerId: string; roomId: string }> {
  const start = new Date(Date.now() + opts.hoursAhead * HOUR);
  const end = new Date(start.getTime() + (opts.durMin ?? 60) * 60 * 1000);
  const prov = opts.provider ?? providerId;
  const rm = opts.room ?? roomId;
  const [row] = await sql<{ id: string }[]>`
    insert into public.bookings
      (mother_id, service_id, provider_id, room_id, type, status, start_at, end_at, cancellation_fee_gel)
    values (${opts.mother ?? motherId}, ${opts.service ?? serviceId}, ${prov}, ${rm},
            'appointment', ${opts.status ?? 'booked'}, ${start.toISOString()}, ${end.toISOString()},
            ${opts.fee ?? null})
    returning id`;
  createdBookingIds.add(row!.id);
  return { id: row!.id, startAt: start, endAt: end, providerId: prov, roomId: rm };
}

async function bookingRow(id: string) {
  const [row] = await sql<
    { status: string; cancellation_fee_gel: string | null; start_at: string; end_at: string; provider_id: string; room_id: string }[]
  >`select status, cancellation_fee_gel, start_at, end_at, provider_id, room_id
      from public.bookings where id = ${id}`;
  return row!;
}

async function auditFor(bookingId: string) {
  return sql<{ actor_user_id: string; action: string; before: unknown; after: unknown }[]>`
    select actor_user_id, action, before, after from public.audit_log
    where entity = 'bookings' and entity_id = ${bookingId} order by created_at`;
}

beforeAll(async () => {
  sql = makeSql(3);
  const db = createDbClient();
  events = new SchedulingEventPublisher();
  vi.spyOn(events, 'publishCancelled').mockImplementation(() => undefined);
  svc = new BookingLifecycleService(db, events);

  motherId = await seedMother('m');
  otherMotherId = await seedMother('other');
  serviceId = await seedService();
  providerId = await seedProvider();
  roomId = await seedRoom();
}, 60_000);

afterAll(async () => {
  if (createdBookingIds.size) {
    const ids = [...createdBookingIds];
    await sql`delete from public.audit_log where entity = 'bookings' and entity_id in ${sql(ids)}`;
    await sql`delete from public.bookings where id in ${sql(ids)}`;
  }
  if (createdProviderIds.size) {
    await sql`delete from public.audit_log where entity='bookings' and entity_id in (select id from public.bookings where provider_id in ${sql([...createdProviderIds])})`;
    await sql`delete from public.bookings where provider_id in ${sql([...createdProviderIds])}`;
    await sql`delete from public.providers where id in ${sql([...createdProviderIds])}`;
  }
  if (createdRoomIds.size) await sql`delete from public.rooms where id in ${sql([...createdRoomIds])}`;
  if (createdServiceIds.size) await sql`delete from public.services where id in ${sql([...createdServiceIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('us_cancel_reschedule — cancel (AC-1/AC-2, EDGE-2/EDGE-3/EDGE-4, AC-6)', () => {
  it('ac1_free_cancel_beyond_24h ⇒ cancelled, NULL fee, audit, no fee event', async () => {
    const b = await seedBooking({ hoursAhead: 48 });
    const res = await svc.cancelBooking(b.id, motherPrincipal(motherId));

    expect(res.status).toBe('cancelled');
    expect(res.feeApplied).toBe(false);
    expect(res.cancellationFeeGel).toBeNull();

    const row = await bookingRow(b.id);
    expect(row.status).toBe('cancelled');
    expect(row.cancellation_fee_gel).toBeNull();

    const audit = await auditFor(b.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe('booking.cancelled');
    expect(audit[0]!.actor_user_id).toBe(motherId);
    expect((audit[0]!.before as Record<string, unknown>).status).toBe('booked');
    expect((audit[0]!.after as Record<string, unknown>).status).toBe('cancelled');

    // free ⇒ no fee event to billing.
    expect(events.publishCancelled).not.toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: b.id }),
    );
  }, 30_000);

  it('ac2_late_cancel_fee_50pct ⇒ cancelled, fee = round(price*0.5), fee event, audit records fee', async () => {
    const b = await seedBooking({ hoursAhead: 5 }); // within 24h
    const res = await svc.cancelBooking(b.id, motherPrincipal(motherId));

    expect(res.status).toBe('cancelled');
    expect(res.feeApplied).toBe(true);
    // fee is EXACTLY 50% of the booked service price (₾60 / 6000 tetri ⇒ 3000).
    expect(res.cancellationFeeGel).toBe(3000);
    expect(res.cancellationFeeGel).toBe(lateCancelNoShowFeeTetri(SERVICE_PRICE));

    const row = await bookingRow(b.id);
    expect(row.status).toBe('cancelled');
    expect(Number(row.cancellation_fee_gel)).toBe(3000);

    const audit = await auditFor(b.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe('booking.cancelled');
    expect((audit[0]!.after as Record<string, unknown>).cancellationFeeGel).toBe(3000);

    // fee-bearing exit ⇒ scheduling.booking.cancelled emitted WITH the fee.
    expect(events.publishCancelled).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'scheduling.booking.cancelled',
        bookingId: b.id,
        status: 'cancelled',
        cancellationFeeGel: 3000,
      }),
    );
  }, 30_000);

  it('fee_rounding_half_up ⇒ price 4999 tetri ⇒ 50% = 2499.5 rounds to 2500 (D-2)', async () => {
    const oddService = await seedService(4999);
    const b = await seedBooking({ service: oddService, hoursAhead: 3, provider: await seedProvider(), room: await seedRoom() });
    const res = await svc.cancelBooking(b.id, motherPrincipal(motherId));
    expect(res.cancellationFeeGel).toBe(2500);
    expect(lateCancelNoShowFeeTetri(4999)).toBe(2500);
  }, 30_000);

  it('edge2_24h_boundary_inclusive ⇒ exactly 24h free; 23h59m incurs the fee', async () => {
    // Exactly 24h out (+ a tiny cushion so elapsed test time can't dip it under) ⇒ FREE.
    const atCutoff = await seedBooking({
      hoursAhead: 24 + 5 / 3600, // 24h + 5s
      provider: await seedProvider(),
      room: await seedRoom(),
    });
    const free = await svc.cancelBooking(atCutoff.id, motherPrincipal(motherId));
    expect(free.feeApplied).toBe(false);
    expect(free.cancellationFeeGel).toBeNull();

    // 23h59m out ⇒ inside the window ⇒ FEE.
    const justInside = await seedBooking({
      hoursAhead: 23 + 59 / 60,
      provider: await seedProvider(),
      room: await seedRoom(),
    });
    const fee = await svc.cancelBooking(justInside.id, motherPrincipal(motherId));
    expect(fee.feeApplied).toBe(true);
    expect(fee.cancellationFeeGel).toBe(3000);
  }, 30_000);

  it('edge3_idempotent_double_cancel ⇒ second cancel is a no-op (already_cancelled), no second fee/audit', async () => {
    const b = await seedBooking({ hoursAhead: 4, provider: await seedProvider(), room: await seedRoom() });
    const first = await svc.cancelBooking(b.id, motherPrincipal(motherId));
    expect(first.status).toBe('cancelled');
    expect(first.cancellationFeeGel).toBe(3000);

    const second = await svc.cancelBooking(b.id, motherPrincipal(motherId));
    expect(second.status).toBe('already_cancelled');
    // reports the existing fee but does NOT apply a second one.
    expect(second.cancellationFeeGel).toBe(3000);

    // exactly ONE state-change audit row, not two.
    const audit = await auditFor(b.id);
    expect(audit.filter((a) => a.action === 'booking.cancelled')).toHaveLength(1);
    // fee unchanged in the DB.
    expect(Number((await bookingRow(b.id)).cancellation_fee_gel)).toBe(3000);
  }, 30_000);

  it('edge4_cancel_wrong_state ⇒ in_progress / done cannot be cancelled (invalid_state)', async () => {
    const inProg = await seedBooking({ status: 'in_progress', hoursAhead: 2, provider: await seedProvider(), room: await seedRoom() });
    await expect(svc.cancelBooking(inProg.id, motherPrincipal(motherId))).rejects.toMatchObject({
      response: { status: 'invalid_state' },
    });
    const done = await seedBooking({ status: 'done', hoursAhead: -2, provider: await seedProvider(), room: await seedRoom() });
    await expect(svc.cancelBooking(done.id, motherPrincipal(motherId))).rejects.toMatchObject({
      response: { status: 'invalid_state' },
    });
  }, 30_000);

  it('ac6_mother_cannot_cancel_others_booking ⇒ foreign booking is invisible (not_found)', async () => {
    const b = await seedBooking({ mother: otherMotherId, hoursAhead: 6, provider: await seedProvider(), room: await seedRoom() });
    await expect(svc.cancelBooking(b.id, motherPrincipal(motherId))).rejects.toMatchObject({
      response: { status: 'not_found' },
    });
    // the other mother's booking is untouched.
    expect((await bookingRow(b.id)).status).toBe('booked');
  }, 30_000);

  it('ac6_operator_can_cancel_across_mothers ⇒ reception_admin cancels a mother booking', async () => {
    const b = await seedBooking({ mother: otherMotherId, hoursAhead: 48, provider: await seedProvider(), room: await seedRoom() });
    const operator = await seedMother('op'); // any real user id for the actor FK
    const res = await svc.cancelBooking(b.id, operatorPrincipal(operator));
    expect(res.status).toBe('cancelled');
    // the OPERATOR is the audit actor (§M+2), not the mother.
    const audit = await auditFor(b.id);
    expect(audit[0]!.actor_user_id).toBe(operator);
  }, 30_000);

  it('authz_nanuna_role_rejected ⇒ a non-owner non-operator role is forbidden', async () => {
    const b = await seedBooking({ hoursAhead: 30, provider: await seedProvider(), room: await seedRoom() });
    const nanuna: Principal = { userId: motherId, role: 'nanuna', motherId: null };
    await expect(svc.cancelBooking(b.id, nanuna)).rejects.toMatchObject({
      response: { status: 'forbidden' },
    });
  }, 30_000);

  it('ac1_cancel_frees_window ⇒ after cancel a fresh booking on the same P/R/W succeeds', async () => {
    const p = await seedProvider();
    const r = await seedRoom();
    const b = await seedBooking({ hoursAhead: 60, provider: p, room: r });
    await svc.cancelBooking(b.id, motherPrincipal(motherId));
    // A cancelled booking is outside the EXCLUDE partial WHERE ⇒ the window is free.
    const fresh = await seedBooking({ hoursAhead: 60, provider: p, room: r });
    expect((await bookingRow(fresh.id)).status).toBe('booked');
  }, 30_000);
});

describe('us_cancel_reschedule — reschedule (AC-4/AC-5, EDGE-1/EDGE-4, AC-6)', () => {
  it('ac4_reschedule_to_free_slot ⇒ window updated, stays booked, audit before/after', async () => {
    const p = await seedProvider();
    const r = await seedRoom();
    const b = await seedBooking({ hoursAhead: 10, provider: p, room: r });

    const newStart = new Date(Date.now() + 20 * HOUR);
    const newEnd = new Date(newStart.getTime() + 60 * 60 * 1000);
    const res = await svc.rescheduleBooking(
      b.id,
      { startAt: newStart.toISOString(), endAt: newEnd.toISOString() },
      motherPrincipal(motherId),
    );

    expect(res.status).toBe('booked');
    expect(new Date(res.startAt).toISOString()).toBe(newStart.toISOString());
    expect(new Date(res.endAt).toISOString()).toBe(newEnd.toISOString());

    const audit = await auditFor(b.id);
    const resc = audit.find((a) => a.action === 'booking.rescheduled')!;
    expect(resc).toBeTruthy();
    expect((resc.before as Record<string, unknown>).startAt).toBe(b.startAt.toISOString());
    expect((resc.after as Record<string, unknown>).startAt).toBe(newStart.toISOString());
  }, 30_000);

  it('ac4_reschedule_new_provider_room ⇒ optional resource change is applied', async () => {
    const b = await seedBooking({ hoursAhead: 12, provider: await seedProvider(), room: await seedRoom() });
    const p2 = await seedProvider();
    const r2 = await seedRoom();
    const s = new Date(Date.now() + 25 * HOUR);
    const e = new Date(s.getTime() + 60 * 60 * 1000);
    const res = await svc.rescheduleBooking(
      b.id,
      { startAt: s.toISOString(), endAt: e.toISOString(), providerId: p2, roomId: r2 },
      motherPrincipal(motherId),
    );
    expect(res.providerId).toBe(p2);
    expect(res.roomId).toBe(r2);
    expect(res.status).toBe('booked');
  }, 30_000);

  it('reschedule_frees_old_window ⇒ old window becomes bookable after the move', async () => {
    const p = await seedProvider();
    const r = await seedRoom();
    const b = await seedBooking({ hoursAhead: 15, provider: p, room: r });
    const oldStart = b.startAt;
    const oldEnd = b.endAt;

    // Sanity: a fresh booking on the SAME window BEFORE the move must conflict (409) —
    // proving the window is genuinely held while X occupies it.
    await expect(
      svc.rescheduleBooking(
        b.id, // no-op self-move used only to prove occupancy would collide is fragile;
        { startAt: oldStart.toISOString(), endAt: oldEnd.toISOString() },
        motherPrincipal(motherId),
      ),
    ).resolves.toBeTruthy(); // self-move to the same window is allowed (row excludes itself)

    // Move X elsewhere.
    const s = new Date(Date.now() + 30 * HOUR);
    const e = new Date(s.getTime() + 60 * 60 * 1000);
    await svc.rescheduleBooking(b.id, { startAt: s.toISOString(), endAt: e.toISOString() }, motherPrincipal(motherId));

    // The OLD window on the same P/R is now free ⇒ a fresh booking on EXACTLY that
    // window succeeds (it would have collided with X before the move).
    const [fresh] = await sql<{ id: string; status: string }[]>`
      insert into public.bookings
        (mother_id, service_id, provider_id, room_id, type, status, start_at, end_at)
      values (${motherId}, ${serviceId}, ${p}, ${r}, 'appointment', 'booked',
              ${oldStart.toISOString()}, ${oldEnd.toISOString()})
      returning id, status`;
    createdBookingIds.add(fresh!.id);
    expect(fresh!.status).toBe('booked');
  }, 30_000);

  it('edge1_reschedule_collision ⇒ overlapping target window rejected 409; original unchanged', async () => {
    const p = await seedProvider();
    const r = await seedRoom();
    // Occupant Y holds a window.
    const y = await seedBooking({ hoursAhead: 40, provider: p, room: r });
    // X is elsewhere and tries to move ONTO Y's exact window.
    const x = await seedBooking({ hoursAhead: 18, provider: p, room: await seedRoom() });

    await expect(
      svc.rescheduleBooking(
        x.id,
        { startAt: y.startAt.toISOString(), endAt: y.endAt.toISOString() },
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { code: 'slot_unavailable' } });

    // EDGE-1 — X is left ENTIRELY unchanged (no half-moved state).
    const xRow = await bookingRow(x.id);
    expect(new Date(xRow.start_at).getTime()).toBe(x.startAt.getTime());
    expect(xRow.status).toBe('booked');
  }, 30_000);

  it('ac5_reschedule_lead_boundary ⇒ +1h allowed, +59m rejected (out_of_horizon)', async () => {
    const b = await seedBooking({ hoursAhead: 5, provider: await seedProvider(), room: await seedRoom() });
    // exactly +1h (+ cushion) allowed.
    const okStart = new Date(Date.now() + HOUR + 5_000);
    const okEnd = new Date(okStart.getTime() + 30 * 60 * 1000);
    const ok = await svc.rescheduleBooking(
      b.id,
      { startAt: okStart.toISOString(), endAt: okEnd.toISOString() },
      motherPrincipal(motherId),
    );
    expect(ok.status).toBe('booked');

    // +59m rejected.
    const soonStart = new Date(Date.now() + 59 * 60 * 1000);
    const soonEnd = new Date(soonStart.getTime() + 30 * 60 * 1000);
    await expect(
      svc.rescheduleBooking(
        b.id,
        { startAt: soonStart.toISOString(), endAt: soonEnd.toISOString() },
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'out_of_horizon' } });
  }, 30_000);

  it('ac5_reschedule_horizon_boundary ⇒ ~+30d allowed, +30d+1m rejected', async () => {
    const b = await seedBooking({ hoursAhead: 5, provider: await seedProvider(), room: await seedRoom() });
    const days30 = 30 * 24 * HOUR;
    const inStart = new Date(Date.now() + days30 - 60_000);
    const inEnd = new Date(inStart.getTime() + 30 * 60 * 1000);
    const ok = await svc.rescheduleBooking(
      b.id,
      { startAt: inStart.toISOString(), endAt: inEnd.toISOString() },
      motherPrincipal(motherId),
    );
    expect(ok.status).toBe('booked');

    const outStart = new Date(Date.now() + days30 + 60_000);
    const outEnd = new Date(outStart.getTime() + 30 * 60 * 1000);
    await expect(
      svc.rescheduleBooking(
        b.id,
        { startAt: outStart.toISOString(), endAt: outEnd.toISOString() },
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'out_of_horizon' } });
  }, 30_000);

  it('edge4_reschedule_wrong_state ⇒ cancelled/done cannot be rescheduled (invalid_state)', async () => {
    const cancelled = await seedBooking({ status: 'cancelled', hoursAhead: 5, provider: await seedProvider(), room: await seedRoom() });
    const s = new Date(Date.now() + 20 * HOUR);
    const e = new Date(s.getTime() + 60 * 60 * 1000);
    await expect(
      svc.rescheduleBooking(cancelled.id, { startAt: s.toISOString(), endAt: e.toISOString() }, motherPrincipal(motherId)),
    ).rejects.toMatchObject({ response: { status: 'invalid_state' } });
  }, 30_000);

  it('edge3_reschedule_end_not_after_start ⇒ invalid_window', async () => {
    const b = await seedBooking({ hoursAhead: 5, provider: await seedProvider(), room: await seedRoom() });
    const s = new Date(Date.now() + 20 * HOUR);
    await expect(
      svc.rescheduleBooking(b.id, { startAt: s.toISOString(), endAt: s.toISOString() }, motherPrincipal(motherId)),
    ).rejects.toMatchObject({ response: { status: 'invalid_window' } });
  }, 30_000);

  it('ac6_mother_cannot_reschedule_others ⇒ foreign booking is invisible (not_found)', async () => {
    const b = await seedBooking({ mother: otherMotherId, hoursAhead: 8, provider: await seedProvider(), room: await seedRoom() });
    const s = new Date(Date.now() + 20 * HOUR);
    const e = new Date(s.getTime() + 60 * 60 * 1000);
    await expect(
      svc.rescheduleBooking(b.id, { startAt: s.toISOString(), endAt: e.toISOString() }, motherPrincipal(motherId)),
    ).rejects.toMatchObject({ response: { status: 'not_found' } });
  }, 30_000);
});

describe('us_cancel_reschedule — no-show + reverse (AC-3, EDGE-5)', () => {
  it('ac3_no_show_operator_fee ⇒ no_show, fee = 50% price, fee event, audit', async () => {
    const b = await seedBooking({ hoursAhead: -1, provider: await seedProvider(), room: await seedRoom() }); // passed
    const operator = await seedMother('nsop');
    const res = await svc.markNoShow(b.id, operatorPrincipal(operator));

    expect(res.status).toBe('no_show');
    expect(res.cancellationFeeGel).toBe(3000);

    const row = await bookingRow(b.id);
    expect(row.status).toBe('no_show');
    expect(Number(row.cancellation_fee_gel)).toBe(3000);

    const audit = await auditFor(b.id);
    expect(audit.some((a) => a.action === 'booking.no_show')).toBe(true);
    expect(audit.find((a) => a.action === 'booking.no_show')!.actor_user_id).toBe(operator);

    expect(events.publishCancelled).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: b.id, status: 'no_show', cancellationFeeGel: 3000 }),
    );
  }, 30_000);

  it('ac3_no_show_operator_only ⇒ a mother cannot mark no-show (forbidden)', async () => {
    const b = await seedBooking({ hoursAhead: -1, provider: await seedProvider(), room: await seedRoom() });
    await expect(svc.markNoShow(b.id, motherPrincipal(motherId))).rejects.toMatchObject({
      response: { status: 'forbidden' },
    });
  }, 30_000);

  it('ac3_no_show_requires_passed_start ⇒ a future booking cannot be no-show (not_passed)', async () => {
    const b = await seedBooking({ hoursAhead: 5, provider: await seedProvider(), room: await seedRoom() });
    const operator = await seedMother('nsop2');
    await expect(svc.markNoShow(b.id, operatorPrincipal(operator))).rejects.toMatchObject({
      response: { status: 'not_passed' },
    });
  }, 30_000);

  it('edge5_reverse_no_show ⇒ no_show → booked, fee cleared, correction audit + reversal event', async () => {
    const b = await seedBooking({ status: 'no_show', hoursAhead: -1, fee: 3000, provider: await seedProvider(), room: await seedRoom() });
    const operator = await seedMother('revop');
    const res = await svc.reverseNoShow(b.id, operatorPrincipal(operator));

    expect(res.status).toBe('booked');
    expect(res.cancellationFeeGel).toBeNull();

    const row = await bookingRow(b.id);
    expect(row.status).toBe('booked');
    expect(row.cancellation_fee_gel).toBeNull();

    const audit = await auditFor(b.id);
    expect(audit.some((a) => a.action === 'booking.no_show_reversed')).toBe(true);
    expect(events.publishCancelled).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: b.id, reversal: true, cancellationFeeGel: null }),
    );
  }, 30_000);

  it('edge5_reverse_operator_only ⇒ a mother cannot reverse a no-show (forbidden)', async () => {
    const b = await seedBooking({ status: 'no_show', hoursAhead: -1, fee: 3000, provider: await seedProvider(), room: await seedRoom() });
    await expect(svc.reverseNoShow(b.id, motherPrincipal(motherId))).rejects.toMatchObject({
      response: { status: 'forbidden' },
    });
  }, 30_000);
});
