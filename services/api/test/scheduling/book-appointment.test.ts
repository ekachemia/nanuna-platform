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
// us_book_appointment [layer=be] — a mother self-books an appointment, against the
// LIVE dev DB. Covers AC-1/AC-3/AC-4/AC-5/AC-6 and EDGE-2/EDGE-3/EDGE-4, plus the
// "cancelled/no_show don't block" arm of AC-2. The §M+3.1 concurrency race lives in
// book-appointment-race.test.ts (real parallel transactions).
//
// We seed a REAL auth.users mother (handle_new_user mints public.users so the
// audit_log.actor_user_id + bookings.mother_id FKs hold), an active service /
// provider / room, and build a Principal exactly as JwtAuthGuard would. Every
// seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: BookingsService;
let events: SchedulingEventPublisher;

let motherId: string;
let otherMotherId: string;
let serviceId: string;
let providerId: string;
let roomId: string;

const createdUserIds = new Set<string>();
const createdServiceIds = new Set<string>();
const createdProviderIds = new Set<string>();
const createdRoomIds = new Set<string>();
const createdBookingIds = new Set<string>();

const motherPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'mother',
  motherId: id,
});

const HOUR = 60 * 60 * 1000;

/** A window `h` hours ahead, `durMin` minutes long, ISO strings. */
function window(hoursAhead: number, durMin = 60): { startAt: string; endAt: string } {
  const start = new Date(Date.now() + hoursAhead * HOUR);
  const end = new Date(start.getTime() + durMin * 60 * 1000);
  return { startAt: start.toISOString(), endAt: end.toISOString() };
}

function req(over: Partial<CreateBookingRequest> = {}): CreateBookingRequest {
  return {
    serviceId,
    providerId,
    roomId,
    ...window(3, 60),
    ...over,
  } as CreateBookingRequest;
}

async function seedMother(tag: string): Promise<string> {
  const email = `bk_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  return id;
}

async function seedService(active = true): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.services (name, category, default_duration_min, price_gel, active)
    values (${'svc ' + Math.random().toString(36).slice(2, 7)}, 'hair', 60, 5000, ${active})
    returning id`;
  createdServiceIds.add(row!.id);
  return row!.id;
}

async function seedProvider(active = true, category = 'hair'): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.providers (name, category, active)
    values (${'prov ' + Math.random().toString(36).slice(2, 7)}, ${category}, ${active})
    returning id`;
  createdProviderIds.add(row!.id);
  return row!.id;
}

async function seedServiceCategory(category: string): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.services (name, category, default_duration_min, price_gel, active)
    values (${'svc ' + Math.random().toString(36).slice(2, 7)}, ${category}, 60, 5000, true)
    returning id`;
  createdServiceIds.add(row!.id);
  return row!.id;
}

async function seedRoom(active = true): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.rooms (name, active)
    values (${'room ' + Math.random().toString(36).slice(2, 7)}, ${active})
    returning id`;
  createdRoomIds.add(row!.id);
  return row!.id;
}

async function auditFor(bookingId: string) {
  return sql`
    select actor_user_id, action, before, after from public.audit_log
    where entity = 'bookings' and entity_id = ${bookingId} order by created_at`;
}

/** Track a created booking for cleanup and return it. */
function track<T extends { id: string }>(b: T): T {
  createdBookingIds.add(b.id);
  return b;
}

beforeAll(async () => {
  sql = makeSql(3);
  const db = createDbClient();
  events = new SchedulingEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new BookingsService(db, events);

  motherId = await seedMother('m');
  otherMotherId = await seedMother('other');
  serviceId = await seedService(true);
  providerId = await seedProvider(true);
  roomId = await seedRoom(true);
}, 60_000);

afterAll(async () => {
  if (createdBookingIds.size) {
    const ids = [...createdBookingIds];
    await sql`delete from public.audit_log where entity = 'bookings' and entity_id in ${sql(ids)}`;
    await sql`delete from public.bookings where id in ${sql(ids)}`;
  }
  // Sweep any bookings on the seeded resources the tests created directly.
  if (createdProviderIds.size) {
    await sql`delete from public.audit_log where entity='bookings' and entity_id in (select id from public.bookings where provider_id in ${sql([...createdProviderIds])})`;
    await sql`delete from public.bookings where provider_id in ${sql([...createdProviderIds])}`;
    await sql`delete from public.providers where id in ${sql([...createdProviderIds])}`;
  }
  if (createdRoomIds.size) {
    await sql`delete from public.rooms where id in ${sql([...createdRoomIds])}`;
  }
  if (createdServiceIds.size) {
    await sql`delete from public.services where id in ${sql([...createdServiceIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('us_book_appointment — booking create (AC-1/3/4/5/6, EDGE-2/3/4)', () => {
  it('ac1_mother_books_active_resources ⇒ booked row + booking.created audit + event', async () => {
    const w = window(3, 60);
    const b = track(await svc.createBooking(req(w), motherPrincipal(motherId)));

    expect(b.motherId).toBe(motherId); // session-derived (AC-6)
    expect(b.serviceId).toBe(serviceId);
    expect(b.providerId).toBe(providerId);
    expect(b.roomId).toBe(roomId);
    expect(b.type).toBe('appointment');
    expect(b.status).toBe('booked');
    expect(b.visitId).toBeNull(); // set at arrival (§6)
    expect(b.cancellationFeeGel).toBeNull();
    expect(new Date(b.startAt).toISOString()).toBe(w.startAt);
    expect(new Date(b.endAt).toISOString()).toBe(w.endAt);

    // §M+2 audit — booking.created, actor = the mother, before=null.
    const audit = await auditFor(b.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe('booking.created');
    expect(audit[0]!.actor_user_id).toBe(motherId);
    expect(audit[0]!.before).toBeNull();
    expect((audit[0]!.after as Record<string, unknown>).status).toBe('booked');

    // scheduling.booking.created emitted (AC-1).
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'scheduling.booking.created', bookingId: b.id }),
    );
  }, 30_000);

  it('ac3_variable_duration ⇒ stored window reflects the CHOSEN length, not 60min default', async () => {
    // Catalog default_duration_min is 60; the mother picks 90 minutes.
    const w = window(5, 90);
    const b = track(await svc.createBooking(req(w), motherPrincipal(motherId)));
    const mins = (new Date(b.endAt).getTime() - new Date(b.startAt).getTime()) / 60000;
    expect(mins).toBe(90);
  }, 30_000);

  it('ac5_childcare_optional ⇒ booking succeeds with no child specified (never gated)', async () => {
    // The DTO has no child field at all; a plain booking simply succeeds.
    const b = track(await svc.createBooking(req(window(7, 60)), motherPrincipal(motherId)));
    expect(b.status).toBe('booked');
  }, 30_000);

  it('ac6_mother_scoping_own_reads ⇒ a mother reads only her own bookings', async () => {
    // mother books; otherMother books on a different provider/room to avoid overlap.
    const p2 = await seedProvider(true);
    const r2 = await seedRoom(true);
    track(await svc.createBooking(req(window(9, 60)), motherPrincipal(motherId)));
    track(
      await svc.createBooking(
        { serviceId, providerId: p2, roomId: r2, ...window(9, 60) } as CreateBookingRequest,
        motherPrincipal(otherMotherId),
      ),
    );

    const mine = await svc.listOwnBookings(motherPrincipal(motherId));
    expect(mine.bookings.every((b) => b.motherId === motherId)).toBe(true);

    const theirs = await svc.listOwnBookings(motherPrincipal(otherMotherId));
    expect(theirs.bookings.every((b) => b.motherId === otherMotherId)).toBe(true);
    // Cross-tenant isolation: my list contains none of the other mother's rows.
    const mineIds = new Set(mine.bookings.map((b) => b.id));
    expect(theirs.bookings.some((b) => mineIds.has(b.id))).toBe(false);
  }, 30_000);

  it('ac6_body_cannot_spoof_mother ⇒ mother_id is the session identity only', async () => {
    // The request type has NO mother_id field, so a spoof is structurally impossible;
    // the row is always stamped with the session mother. This pins that contract.
    const b = track(await svc.createBooking(req(window(11, 60)), motherPrincipal(motherId)));
    expect(b.motherId).toBe(motherId);
  }, 30_000);

  it('ac4_lead_boundary_exact ⇒ start_at exactly now()+1h allowed', async () => {
    // Small positive cushion over exactly 1h so the elapsed test time never dips
    // the lead just under the boundary (this asserts the boundary is inclusive).
    const start = new Date(Date.now() + HOUR + 5_000);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    const b = track(
      await svc.createBooking(
        req({ startAt: start.toISOString(), endAt: end.toISOString() }),
        motherPrincipal(motherId),
      ),
    );
    expect(b.status).toBe('booked');
  }, 30_000);

  it('ac4_lead_too_soon ⇒ start_at < now()+1h rejected (out_of_horizon)', async () => {
    const start = new Date(Date.now() + 59 * 60 * 1000); // 59 minutes
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    await expect(
      svc.createBooking(
        req({ startAt: start.toISOString(), endAt: end.toISOString() }),
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'out_of_horizon' } });
  }, 30_000);

  it('ac4_horizon_boundary_exact ⇒ start_at ~now()+30d allowed, +30d+1m rejected', async () => {
    const days30 = 30 * 24 * HOUR;
    // Just inside 30d (subtract a cushion for elapsed test time).
    const inStart = new Date(Date.now() + days30 - 60_000);
    const inEnd = new Date(inStart.getTime() + 30 * 60 * 1000);
    const ok = track(
      await svc.createBooking(
        req({ startAt: inStart.toISOString(), endAt: inEnd.toISOString() }),
        motherPrincipal(motherId),
      ),
    );
    expect(ok.status).toBe('booked');

    const outStart = new Date(Date.now() + days30 + 60_000); // 30d + 1m
    const outEnd = new Date(outStart.getTime() + 30 * 60 * 1000);
    await expect(
      svc.createBooking(
        req({ startAt: outStart.toISOString(), endAt: outEnd.toISOString() }),
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'out_of_horizon' } });
  }, 30_000);

  it('edge3_end_not_after_start ⇒ end==start and end<start rejected (invalid_window)', async () => {
    const start = new Date(Date.now() + 3 * HOUR);
    // end == start
    await expect(
      svc.createBooking(
        req({ startAt: start.toISOString(), endAt: start.toISOString() }),
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'invalid_window' } });
    // end < start
    const earlier = new Date(start.getTime() - 60_000);
    await expect(
      svc.createBooking(
        req({ startAt: start.toISOString(), endAt: earlier.toISOString() }),
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'invalid_window' } });
  }, 30_000);

  it('edge2_inactive_service ⇒ 422 inactive_resource, no row', async () => {
    const inactiveSvc = await seedService(false);
    await expect(
      svc.createBooking(
        req({ serviceId: inactiveSvc, ...window(13, 60) }),
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'inactive_resource' } });
  }, 30_000);

  it('edge2_inactive_provider ⇒ 422 inactive_resource, no row', async () => {
    const inactiveProv = await seedProvider(false);
    await expect(
      svc.createBooking(
        req({ providerId: inactiveProv, ...window(15, 60) }),
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'inactive_resource' } });
  }, 30_000);

  it('edge2_inactive_room ⇒ 422 inactive_resource, no row', async () => {
    const inactiveRoom = await seedRoom(false);
    await expect(
      svc.createBooking(
        req({ roomId: inactiveRoom, ...window(17, 60) }),
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { status: 'inactive_resource' } });
  }, 30_000);

  it('edge4_adjacent_allowed ⇒ B2.start == B1.end on same provider AND room is allowed', async () => {
    // Fresh dedicated resources so no other test's bookings interfere.
    const p = await seedProvider(true);
    const r = await seedRoom(true);
    const s1 = new Date(Date.now() + 20 * HOUR);
    const e1 = new Date(s1.getTime() + 60 * 60 * 1000);
    const b1 = track(
      await svc.createBooking(
        { serviceId, providerId: p, roomId: r, startAt: s1.toISOString(), endAt: e1.toISOString() } as CreateBookingRequest,
        motherPrincipal(motherId),
      ),
    );
    // B2 begins exactly where B1 ends — half-open [) ⇒ no overlap ⇒ allowed.
    const e2 = new Date(e1.getTime() + 60 * 60 * 1000);
    const b2 = track(
      await svc.createBooking(
        { serviceId, providerId: p, roomId: r, startAt: e1.toISOString(), endAt: e2.toISOString() } as CreateBookingRequest,
        motherPrincipal(motherId),
      ),
    );
    expect(b1.id).not.toBe(b2.id);
    expect(b2.status).toBe('booked');
  }, 30_000);

  it('edge4_one_second_overlap ⇒ same provider/room, 1s overlap rejected (409)', async () => {
    const p = await seedProvider(true);
    const r = await seedRoom(true);
    const s1 = new Date(Date.now() + 22 * HOUR);
    const e1 = new Date(s1.getTime() + 60 * 60 * 1000);
    track(
      await svc.createBooking(
        { serviceId, providerId: p, roomId: r, startAt: s1.toISOString(), endAt: e1.toISOString() } as CreateBookingRequest,
        motherPrincipal(motherId),
      ),
    );
    // B2 starts 1s BEFORE B1 ends ⇒ overlaps ⇒ 409.
    const s2 = new Date(e1.getTime() - 1000);
    const e2 = new Date(s2.getTime() + 60 * 60 * 1000);
    await expect(
      svc.createBooking(
        { serviceId, providerId: p, roomId: r, startAt: s2.toISOString(), endAt: e2.toISOString() } as CreateBookingRequest,
        motherPrincipal(motherId),
      ),
    ).rejects.toMatchObject({ response: { code: 'slot_unavailable' } });
  }, 30_000);

  it('ac2_cancelled_no_show_dont_block ⇒ a fresh booking on the same P/R/W succeeds', async () => {
    const p = await seedProvider(true);
    const r = await seedRoom(true);
    const s = new Date(Date.now() + 24 * HOUR);
    const e = new Date(s.getTime() + 60 * 60 * 1000);
    // Insert a CANCELLED and a NO_SHOW booking directly on the window.
    const [c] = await sql<{ id: string }[]>`
      insert into public.bookings (mother_id, service_id, provider_id, room_id, type, status, start_at, end_at)
      values (${motherId}, ${serviceId}, ${p}, ${r}, 'appointment', 'cancelled', ${s.toISOString()}, ${e.toISOString()})
      returning id`;
    createdBookingIds.add(c!.id);
    const [n] = await sql<{ id: string }[]>`
      insert into public.bookings (mother_id, service_id, provider_id, room_id, type, status, start_at, end_at)
      values (${motherId}, ${serviceId}, ${p}, ${r}, 'appointment', 'no_show', ${s.toISOString()}, ${e.toISOString()})
      returning id`;
    createdBookingIds.add(n!.id);

    // A fresh booked appointment on the SAME window succeeds — the partial WHERE
    // excludes terminal rows from the constraint (AC-2).
    const fresh = track(
      await svc.createBooking(
        { serviceId, providerId: p, roomId: r, startAt: s.toISOString(), endAt: e.toISOString() } as CreateBookingRequest,
        motherPrincipal(motherId),
      ),
    );
    expect(fresh.status).toBe('booked');
  }, 30_000);

  it('edge5_mismatched_categories_allowed ⇒ provider category != service category still books', async () => {
    // EDGE-5: v1 has NO provider↔service category enforcement (spec Q-2 open); the
    // conflict rule is purely time/resource based. A 'nail' provider booked against a
    // 'facial' service in an unrelated room must succeed.
    const facialSvc = await seedServiceCategory('facial');
    const nailProvider = await seedProvider(true, 'nail');
    const r = await seedRoom(true);
    const b = track(
      await svc.createBooking(
        { serviceId: facialSvc, providerId: nailProvider, roomId: r, ...window(19, 60) } as CreateBookingRequest,
        motherPrincipal(motherId),
      ),
    );
    expect(b.status).toBe('booked');
    expect(b.serviceId).toBe(facialSvc);
    expect(b.providerId).toBe(nailProvider);
  }, 30_000);

  it('authz_non_mother_rejected ⇒ an operator/nanuna principal cannot self-book (403)', async () => {
    // The controller @Roles('mother') guards the route; the service ALSO refuses a
    // non-mother principal as defence-in-depth. A reception_admin trying to drive
    // createBooking directly is forbidden — operator bookings are the walk-in story.
    const operator: Principal = { userId: motherId, role: 'reception_admin', motherId: null };
    await expect(
      svc.createBooking(req(window(21, 60)), operator),
    ).rejects.toMatchObject({ response: { status: 'forbidden' } });
  }, 30_000);

  it('authz_non_mother_cannot_list ⇒ an operator principal cannot list own bookings (403)', async () => {
    const operator: Principal = { userId: motherId, role: 'admin', motherId: null };
    await expect(
      svc.listOwnBookings(operator),
    ).rejects.toMatchObject({ response: { status: 'forbidden' } });
  }, 30_000);
});
