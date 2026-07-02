import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { WalkInService } from '../../src/modules/scheduling/walk-in.service.js';
import { SchedulingEventPublisher } from '../../src/modules/scheduling/scheduling.events.js';
import type { CreateWalkInRequest } from '../../src/modules/scheduling/dto/walk-in.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_walk_in_booking [layer=be] — reception (reception_admin) creates an on-arrival
// walk-in for a chosen mother, against the LIVE dev DB. Covers AC-1/AC-3/AC-4/AC-5
// and EDGE-2(no free)/EDGE-3(inactive+window)/EDGE-4(lifecycle), plus the D-3
// mother_id validation and the AC-2 "cancelled/no_show don't block" arm. The §M+3.1
// concurrency race (incl. the MANDATORY cross-type walk-in vs appointment race) lives
// in walk-in-booking-race.test.ts (real parallel transactions).
//
// A walk-in REUSES the exact BOOKINGS table + EXCLUDE constraints as us_book_appointment
// (no new migration). We seed a REAL auth.users mother + operator (handle_new_user mints
// public.users so the audit_log.actor + bookings.mother_id FKs hold), promote the
// operator to reception_admin, and build the operator Principal exactly as JwtAuthGuard
// would. Every seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: WalkInService;
let events: SchedulingEventPublisher;
let publishSpy: ReturnType<typeof vi.spyOn>;

let motherId: string;
let operatorId: string;
let serviceId: string;
let providerId: string;
let roomId: string;

const createdUserIds = new Set<string>();
const createdServiceIds = new Set<string>();
const createdProviderIds = new Set<string>();
const createdRoomIds = new Set<string>();
const createdBookingIds = new Set<string>();

/** The operator drives the walk-in create; role=reception_admin, no motherId of its own. */
const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

const HOUR = 60 * 60 * 1000;

/** A window `h` hours from now, `durMin` minutes long, ISO strings. */
function window(hoursFromNow: number, durMin = 60): { startAt: string; endAt: string } {
  const start = new Date(Date.now() + hoursFromNow * HOUR);
  const end = new Date(start.getTime() + durMin * 60 * 1000);
  return { startAt: start.toISOString(), endAt: end.toISOString() };
}

function req(over: Partial<CreateWalkInRequest> = {}): CreateWalkInRequest {
  return {
    motherId,
    serviceId,
    providerId,
    roomId,
    // Default: a walk-in starting ~now (0h ahead), 60min — the on-arrival case.
    ...window(0, 60),
    ...over,
  } as CreateWalkInRequest;
}

async function seedMother(tag: string): Promise<string> {
  const email = `wi_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  // handle_new_user mints public.users at role='mother' by default — no update needed.
  return id;
}

async function seedOperator(): Promise<string> {
  const email = `wiop_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  // Promote the public.users mirror to reception_admin (the audit actor).
  await sql`update public.users set role = 'reception_admin' where id = ${id}`;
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

async function seedProvider(active = true): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.providers (name, category, active)
    values (${'prov ' + Math.random().toString(36).slice(2, 7)}, 'hair', ${active})
    returning id`;
  createdProviderIds.add(row!.id);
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

/** Directly insert an existing (booked/in_progress/cancelled/no_show) row to contend against. */
async function insertExisting(opts: {
  status: 'booked' | 'in_progress' | 'cancelled' | 'no_show';
  providerId: string;
  roomId: string;
  startAt: string;
  endAt: string;
  type?: 'appointment' | 'walk_in';
}): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.bookings
      (mother_id, service_id, provider_id, room_id, type, status, start_at, end_at)
    values
      (${motherId}, ${serviceId}, ${opts.providerId}, ${opts.roomId},
       ${opts.type ?? 'appointment'}, ${opts.status}, ${opts.startAt}, ${opts.endAt})
    returning id`;
  createdBookingIds.add(row!.id);
  return row!.id;
}

async function auditRowsFor(bookingId: string): Promise<
  { action: string; actor_user_id: string | null; after: Record<string, unknown> | null }[]
> {
  return sql`
    select action, actor_user_id, after from public.audit_log
    where entity = 'bookings' and entity_id = ${bookingId}` as unknown as Promise<
    { action: string; actor_user_id: string | null; after: Record<string, unknown> | null }[]
  >;
}

beforeAll(async () => {
  sql = makeSql(4);
  const db = createDbClient();
  events = new SchedulingEventPublisher();
  publishSpy = vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new WalkInService(db, events);
  motherId = await seedMother('owner');
  operatorId = await seedOperator();
  serviceId = await seedService();
  providerId = await seedProvider();
  roomId = await seedRoom();
}, 60_000);

afterAll(async () => {
  // Capture any bookings the service created for this mother so cleanup is complete.
  const rows = await sql<{ id: string }[]>`
    select id from public.bookings where mother_id = ${motherId}`;
  for (const r of rows) createdBookingIds.add(r.id);
  const ids = [...createdBookingIds];
  if (ids.length) {
    await sql`delete from public.audit_log where entity = 'bookings' and entity_id in ${sql(ids)}`;
    await sql`delete from public.bookings where id in ${sql(ids)}`;
  }
  if (createdProviderIds.size)
    await sql`delete from public.providers where id in ${sql([...createdProviderIds])}`;
  if (createdRoomIds.size)
    await sql`delete from public.rooms where id in ${sql([...createdRoomIds])}`;
  if (createdServiceIds.size)
    await sql`delete from public.services where id in ${sql([...createdServiceIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('us_walk_in_booking — reception creates a walk-in (service, live DB)', () => {
  it('ac1_operator_creates_walk_in_in_progress: type=walk_in, status=in_progress, mother owner, audit+event', async () => {
    publishSpy.mockClear();
    const w = window(0, 45);
    const created = await svc.createWalkIn(
      req({ startAt: w.startAt, endAt: w.endAt }),
      operatorPrincipal(operatorId),
    );
    createdBookingIds.add(created.id);

    // AC-1 / D-1 — walk-in born at in_progress, type walk_in, owned by the mother,
    // visit_id null (binds to the open visit at arrival — OOS-3).
    expect(created.type).toBe('walk_in');
    expect(created.status).toBe('in_progress');
    expect(created.motherId).toBe(motherId);
    expect(created.serviceId).toBe(serviceId);
    expect(created.providerId).toBe(providerId);
    expect(created.roomId).toBe(roomId);
    expect(created.visitId).toBeNull();

    // §M+2 audit — booking.created, ACTOR = the operator (not the mother).
    const audit = await auditRowsFor(created.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe('booking.created');
    expect(audit[0]!.actor_user_id).toBe(operatorId);
    expect(audit[0]!.after).toMatchObject({
      status: 'in_progress',
      type: 'walk_in',
      motherId,
    });

    // scheduling.booking.created emitted after commit.
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'scheduling.booking.created', bookingId: created.id }),
    );
  }, 30_000);

  it('ac3_variable_duration_at_creation: chosen window reflected, not the catalog default', async () => {
    // service default_duration_min is 60; reception sets 90. Fresh provider/room so
    // the ~now window can't collide with another happy-path test on the shared pair.
    const provider = await seedProvider();
    const room = await seedRoom();
    const w = window(0, 90);
    const created = await svc.createWalkIn(
      req({ providerId: provider, roomId: room, startAt: w.startAt, endAt: w.endAt }),
      operatorPrincipal(operatorId),
    );
    createdBookingIds.add(created.id);
    const durMs = new Date(created.endAt).getTime() - new Date(created.startAt).getTime();
    expect(durMs).toBe(90 * 60 * 1000);
  }, 30_000);

  it('ac4_no_horizon_or_lead: a walk-in starting NOW is accepted (appointment lead/horizon does NOT apply)', async () => {
    // Under us_book_appointment this would be rejected out_of_horizon (< 1h lead).
    const provider = await seedProvider();
    const room = await seedRoom();
    const start = new Date(Date.now() + 60 * 1000); // 1 minute from now — well under 1h lead
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    const created = await svc.createWalkIn(
      req({ providerId: provider, roomId: room, startAt: start.toISOString(), endAt: end.toISOString() }),
      operatorPrincipal(operatorId),
    );
    createdBookingIds.add(created.id);
    expect(created.status).toBe('in_progress');
  }, 30_000);

  it('ac4_startat_defaults_to_now_when_omitted: omitted startAt anchors to server now()', async () => {
    const provider = await seedProvider();
    const room = await seedRoom();
    const before = Date.now();
    const end = new Date(before + 60 * 60 * 1000).toISOString();
    const created = await svc.createWalkIn(
      { motherId, serviceId, providerId: provider, roomId: room, endAt: end } as CreateWalkInRequest,
      operatorPrincipal(operatorId),
    );
    createdBookingIds.add(created.id);
    const startMs = new Date(created.startAt).getTime();
    // start anchored to ~now (allow a generous few-second window for the round-trip).
    expect(startMs).toBeGreaterThanOrEqual(before - 1000);
    expect(startMs).toBeLessThanOrEqual(Date.now() + 5000);
  }, 30_000);

  it('ac5_childcare_optional: walk-in created with no child in care ⇒ succeeds', async () => {
    // The DTO carries no child field; a walk-in is never gated on childcare.
    const provider = await seedProvider();
    const room = await seedRoom();
    const w = window(0, 60);
    const created = await svc.createWalkIn(
      req({ providerId: provider, roomId: room, startAt: w.startAt, endAt: w.endAt }),
      operatorPrincipal(operatorId),
    );
    createdBookingIds.add(created.id);
    expect(created.id).toBeTruthy();
  }, 30_000);

  it('edge3_inactive_service: walk-in against a deactivated service ⇒ 422, no row', async () => {
    const inactiveService = await seedService(false);
    await expect(
      svc.createWalkIn(req({ serviceId: inactiveService }), operatorPrincipal(operatorId)),
    ).rejects.toMatchObject({ status: 422 });
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings where service_id = ${inactiveService}`;
    expect(n).toBe(0);
  }, 30_000);

  it('edge3_inactive_provider: walk-in against a deactivated provider ⇒ 422, no row', async () => {
    const inactiveProvider = await seedProvider(false);
    await expect(
      svc.createWalkIn(req({ providerId: inactiveProvider }), operatorPrincipal(operatorId)),
    ).rejects.toMatchObject({ status: 422 });
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings where provider_id = ${inactiveProvider}`;
    expect(n).toBe(0);
  }, 30_000);

  it('edge3_inactive_room: walk-in against a deactivated room ⇒ 422, no row', async () => {
    const inactiveRoom = await seedRoom(false);
    await expect(
      svc.createWalkIn(req({ roomId: inactiveRoom }), operatorPrincipal(operatorId)),
    ).rejects.toMatchObject({ status: 422 });
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings where room_id = ${inactiveRoom}`;
    expect(n).toBe(0);
  }, 30_000);

  it('edge3_window: end_at <= start_at ⇒ 422', async () => {
    const start = new Date(Date.now() + HOUR).toISOString();
    const end = new Date(Date.now() + HOUR).toISOString(); // equal ⇒ invalid
    await expect(
      svc.createWalkIn(
        { motherId, serviceId, providerId, roomId, startAt: start, endAt: end } as CreateWalkInRequest,
        operatorPrincipal(operatorId),
      ),
    ).rejects.toMatchObject({ status: 422 });
  }, 30_000);

  it('d3_motherid_must_be_a_mother: motherId pointing at a non-mother user ⇒ 422, no row', async () => {
    // The operator's own id is role=reception_admin, not a mother.
    await expect(
      svc.createWalkIn(req({ motherId: operatorId }), operatorPrincipal(operatorId)),
    ).rejects.toMatchObject({ status: 422 });
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings where mother_id = ${operatorId}`;
    expect(n).toBe(0);
  }, 30_000);

  it('d3_motherid_unknown: motherId pointing at no user ⇒ 422', async () => {
    await expect(
      svc.createWalkIn(req({ motherId: crypto.randomUUID() }), operatorPrincipal(operatorId)),
    ).rejects.toMatchObject({ status: 422 });
  }, 30_000);

  it('ac2_conflict_with_existing_appointment: overlapping booked appointment on the provider ⇒ 409, no walk-in row', async () => {
    const provider = await seedProvider();
    const rA = await seedRoom();
    const rB = await seedRoom();
    const start = new Date(Date.now() + 2 * HOUR);
    const end = new Date(start.getTime() + HOUR);
    // An existing booked APPOINTMENT holds this provider/window.
    await insertExisting({
      status: 'booked',
      type: 'appointment',
      providerId: provider,
      roomId: rA,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    });
    // Walk-in onto the SAME provider (different room) for an overlapping window ⇒ 409.
    await expect(
      svc.createWalkIn(
        req({ providerId: provider, roomId: rB, startAt: start.toISOString(), endAt: end.toISOString() }),
        operatorPrincipal(operatorId),
      ),
    ).rejects.toMatchObject({ status: 409 });
    // Exactly one booking on that provider/window (the appointment); no walk-in row.
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings
      where provider_id = ${provider} and type = 'walk_in'`;
    expect(n).toBe(0);
  }, 30_000);

  it('ac2_terminal_does_not_block: a cancelled booking on the same provider/window ⇒ walk-in succeeds', async () => {
    const provider = await seedProvider();
    const rA = await seedRoom();
    const rB = await seedRoom();
    const start = new Date(Date.now() + 3 * HOUR);
    const end = new Date(start.getTime() + HOUR);
    await insertExisting({
      status: 'cancelled',
      providerId: provider,
      roomId: rA,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    });
    const created = await svc.createWalkIn(
      req({ providerId: provider, roomId: rB, startAt: start.toISOString(), endAt: end.toISOString() }),
      operatorPrincipal(operatorId),
    );
    createdBookingIds.add(created.id);
    expect(created.status).toBe('in_progress');
  }, 30_000);

  it('authz_non_operator_rejected: a mother principal driving createWalkIn ⇒ 403, no row', async () => {
    // Operator-gated (§3, tech.md): the route is RolesGuard('reception_admin','admin');
    // the SERVICE also enforces the role as defence-in-depth. A mother (or nanuna) that
    // reached the service must be rejected 403 and create nothing — this covers the
    // service's ForbiddenException branch that the RolesGuard-only e2e path never hits.
    const provider = await seedProvider();
    const room = await seedRoom();
    const w = window(0, 60);
    const motherAsCaller: Principal = { userId: motherId, role: 'mother', motherId };
    await expect(
      svc.createWalkIn(
        req({ providerId: provider, roomId: room, startAt: w.startAt, endAt: w.endAt }),
        motherAsCaller,
      ),
    ).rejects.toMatchObject({ status: 403 });
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.bookings where provider_id = ${provider}`;
    expect(n).toBe(0);
  }, 30_000);

  it('edge4_lifecycle_supports_booked_then_in_progress: the enum + machine hold', async () => {
    // Default create is in_progress (D-1). This confirms the enum still carries the
    // booked → in_progress path for a pre-arrival pre-create (EDGE-4) without schema change.
    const provider = await seedProvider();
    const room = await seedRoom();
    const start = new Date(Date.now() + 5 * HOUR);
    const end = new Date(start.getTime() + HOUR);
    const id = await insertExisting({
      status: 'booked',
      type: 'walk_in',
      providerId: provider,
      roomId: room,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    });
    await sql`update public.bookings set status = 'in_progress' where id = ${id}`;
    const [row] = await sql<{ status: string }[]>`select status from public.bookings where id = ${id}`;
    expect(row!.status).toBe('in_progress');
  }, 30_000);
});
