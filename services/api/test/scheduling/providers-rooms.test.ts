import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ProvidersService } from '../../src/modules/scheduling/providers.service.js';
import { RoomsService } from '../../src/modules/scheduling/rooms.service.js';
import { CreateProviderRequest, UpdateProviderRequest } from '../../src/modules/scheduling/dto/provider.dto.js';
import { CreateRoomRequest } from '../../src/modules/scheduling/dto/room.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_providers_rooms [layer=be] — CRUD over the two bookable resources
// (PROVIDERS + ROOMS), against the LIVE dev DB. Mirrors service-catalog.test.ts.
//
// A reception_admin (operator) creates / edits / deactivates / reactivates a
// provider and a room. We seed a REAL auth.users operator (handle_new_user mints
// public.users so audit_log.actor_user_id FKs hold), build a Principal exactly as
// JwtAuthGuard would, and drive the services. Key rules under test:
//   - DELETE = DEACTIVATE (active = false), never a hard delete (D-1);
//   - every mutation writes an AUDIT_LOG row with before/after, actor = operator (§M+2);
//   - duplicate display names are ALLOWED (EDGE-3) — two rows, distinct ids;
//   - validation rejects an invalid category / blank name with no row (EDGE-2, EDGE-4);
//   - rooms have no category (AC-2).
// Every seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let providersSvc: ProvidersService;
let roomsSvc: RoomsService;
let operator: string; // reception_admin

const createdProviderIds = new Set<string>();
const createdRoomIds = new Set<string>();
const createdUserIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedOperator(): Promise<string> {
  const email = `pr_op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  await sql`update public.users set role = 'reception_admin'::user_role where id = ${id}`;
  createdUserIds.add(id);
  return id;
}

async function makeProvider(
  fields: Partial<{ name: string; category: 'hair' | 'nail' | 'facial' | 'wellness' }> = {},
): Promise<string> {
  const res = await providersSvc.create(
    {
      name: fields.name ?? `Provider ${Math.random().toString(36).slice(2, 7)}`,
      category: fields.category ?? 'hair',
    },
    operatorPrincipal(operator),
  );
  createdProviderIds.add(res.id);
  return res.id;
}

async function makeRoom(fields: Partial<{ name: string }> = {}): Promise<string> {
  const res = await roomsSvc.create(
    { name: fields.name ?? `Room ${Math.random().toString(36).slice(2, 7)}` },
    operatorPrincipal(operator),
  );
  createdRoomIds.add(res.id);
  return res.id;
}

async function auditFor(entity: 'providers' | 'rooms', id: string, action?: string) {
  if (action) {
    return sql`
      select actor_user_id, action, before, after from public.audit_log
      where entity = ${entity} and entity_id = ${id} and action = ${action}
      order by created_at`;
  }
  return sql`
    select actor_user_id, action, before, after from public.audit_log
    where entity = ${entity} and entity_id = ${id}
    order by created_at`;
}

beforeAll(async () => {
  sql = makeSql(3);
  const db = createDbClient();
  providersSvc = new ProvidersService(db);
  roomsSvc = new RoomsService(db);
  operator = await seedOperator();
}, 60_000);

afterAll(async () => {
  if (createdProviderIds.size) {
    await sql`delete from public.audit_log where entity = 'providers' and entity_id in ${sql([...createdProviderIds])}`;
    await sql`delete from public.providers where id in ${sql([...createdProviderIds])}`;
  }
  if (createdRoomIds.size) {
    await sql`delete from public.audit_log where entity = 'rooms' and entity_id in ${sql([...createdRoomIds])}`;
    await sql`delete from public.rooms where id in ${sql([...createdRoomIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

// === PROVIDERS =============================================================

describe('ac1_create a provider (AC-1)', () => {
  it('ac1_creates an active row with category, audit provider.created (before null, after row, actor = operator)', async () => {
    const res = await providersSvc.create(
      { name: 'Nino (Stylist)', category: 'hair' },
      operatorPrincipal(operator),
    );
    createdProviderIds.add(res.id);

    expect(res.active).toBe(true);
    expect(res.category).toBe('hair');
    expect(res.name).toBe('Nino (Stylist)');

    const rows = await sql`select active, category from public.providers where id = ${res.id}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.active).toBe(true);
    expect(rows[0]!.category).toBe('hair');

    const audit = await auditFor('providers', res.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('provider.created');
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect(audit[0]!.before).toBeNull();
    const after = audit[0]!.after as Record<string, unknown>;
    expect(after.category).toBe('hair');
    expect(after.active).toBe(true);
  });

  it('ac1_a provider name with surrounding whitespace is trimmed', async () => {
    const res = await providersSvc.create(
      { name: '  Mariam  ', category: 'nail' },
      operatorPrincipal(operator),
    );
    createdProviderIds.add(res.id);
    expect(res.name).toBe('Mariam');
  });
});

describe('ac3_edit a provider (AC-3)', () => {
  it('ac3_updates name/category, audit provider.updated with before/after limited to changed fields', async () => {
    const id = await makeProvider({ name: 'Old Name', category: 'facial' });

    const res = await providersSvc.update(id, { name: 'New Name', category: 'wellness' }, operatorPrincipal(operator));
    expect(res.name).toBe('New Name');
    expect(res.category).toBe('wellness');

    const audit = await auditFor('providers', id, 'provider.updated');
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    const before = audit[0]!.before as Record<string, unknown>;
    const after = audit[0]!.after as Record<string, unknown>;
    expect(before.name).toBe('Old Name');
    expect(after.name).toBe('New Name');
    expect(before.category).toBe('facial');
    expect(after.category).toBe('wellness');
  });

  it('ac3_a no-op edit (same values) writes neither a row change nor an audit', async () => {
    const id = await makeProvider({ name: 'Stable', category: 'hair' });
    const before = await sql`select updated_at from public.providers where id = ${id}`;
    await providersSvc.update(id, { name: 'Stable', category: 'hair' }, operatorPrincipal(operator));
    const after = await sql`select updated_at from public.providers where id = ${id}`;
    expect(after[0]!.updated_at).toEqual(before[0]!.updated_at);
    expect((await auditFor('providers', id, 'provider.updated')).length).toBe(0);
  });

  it('ac3_editing a missing provider id ⇒ NotFound, no audit', async () => {
    const ghost = crypto.randomUUID();
    await expect(
      providersSvc.update(ghost, { name: 'x' }, operatorPrincipal(operator)),
    ).rejects.toThrow();
    const audit = await sql`select 1 from public.audit_log where entity='providers' and entity_id=${ghost}`;
    expect(audit.length).toBe(0);
  });
});

describe('ac4_deactivate a provider = soft-delete, never hard-delete (AC-4, D-1)', () => {
  it('ac4_deactivate sets active=false, row still present, audit provider.deactivated (active→inactive)', async () => {
    const id = await makeProvider();
    const res = await providersSvc.deactivate(id, operatorPrincipal(operator));
    expect(res.active).toBe(false);

    // row STILL EXISTS (soft-delete) — referenceable by historical BOOKINGS (AC-5, D-1).
    const rows = await sql`select active from public.providers where id = ${id}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.active).toBe(false);

    const audit = await auditFor('providers', id, 'provider.deactivated');
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect((audit[0]!.before as Record<string, unknown>).active).toBe(true);
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(false);
  });

  it('ac4_re-deactivate is idempotent — no duplicate write or audit', async () => {
    const id = await makeProvider();
    await providersSvc.deactivate(id, operatorPrincipal(operator));
    await providersSvc.deactivate(id, operatorPrincipal(operator));
    expect((await auditFor('providers', id, 'provider.deactivated')).length).toBe(1);
  });
});

describe('ac5_deactivated provider keeps history + drops out of the active (bookable) list (AC-5)', () => {
  it('ac5_status=active excludes a deactivated provider; inactive includes it; all includes both; row resolves by id', async () => {
    const activeId = await makeProvider({ name: `PActive ${crypto.randomUUID()}` });
    const inactiveId = await makeProvider({ name: `PInactive ${crypto.randomUUID()}` });
    await providersSvc.deactivate(inactiveId, operatorPrincipal(operator));

    const active = await providersSvc.list('active');
    const activeIds = active.providers.map((p) => p.id);
    expect(activeIds).toContain(activeId);
    expect(activeIds).not.toContain(inactiveId);

    const inactive = await providersSvc.list('inactive');
    const inactiveIds = inactive.providers.map((p) => p.id);
    expect(inactiveIds).toContain(inactiveId);
    expect(inactiveIds).not.toContain(activeId);

    const all = await providersSvc.list('all');
    const allIds = all.providers.map((p) => p.id);
    expect(allIds).toContain(activeId);
    expect(allIds).toContain(inactiveId);

    // AC-5: inactive row keeps its id and stays referenceable (never hard-deleted).
    const still = await sql`select active from public.providers where id = ${inactiveId}`;
    expect(still.length).toBe(1);
    expect(still[0]!.active).toBe(false);
  });
});

describe('ac6_reactivate a provider (AC-6)', () => {
  it('ac6_reactivate sets active=true, audit provider.reactivated, reappears in the active list', async () => {
    const id = await makeProvider({ name: `PReact ${crypto.randomUUID()}` });
    await providersSvc.deactivate(id, operatorPrincipal(operator));
    const res = await providersSvc.reactivate(id, operatorPrincipal(operator));
    expect(res.active).toBe(true);

    const audit = await auditFor('providers', id, 'provider.reactivated');
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as Record<string, unknown>).active).toBe(false);
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(true);

    expect((await providersSvc.list('active')).providers.map((p) => p.id)).toContain(id);
  });

  it('ac6_re-activate of an already-active provider is idempotent — no duplicate audit', async () => {
    const id = await makeProvider();
    await providersSvc.reactivate(id, operatorPrincipal(operator));
    expect((await auditFor('providers', id, 'provider.reactivated')).length).toBe(0);
  });
});

// === ROOMS =================================================================

describe('ac2_create a room (AC-2)', () => {
  it('ac2_creates an active row with NO category, audit room.created (before null, after row, actor = operator)', async () => {
    const res = await roomsSvc.create({ name: 'Room A' }, operatorPrincipal(operator));
    createdRoomIds.add(res.id);

    expect(res.active).toBe(true);
    expect(res.name).toBe('Room A');
    // AC-2: rooms have no category field on the read model.
    expect((res as Record<string, unknown>).category).toBeUndefined();

    // AC-2: the rooms table has no category column at all.
    const cols = await sql`
      select column_name from information_schema.columns
      where table_schema='public' and table_name='rooms'`;
    const colNames = cols.map((c) => c.column_name as string);
    expect(colNames).not.toContain('category');

    const audit = await auditFor('rooms', res.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('room.created');
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect(audit[0]!.before).toBeNull();
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(true);
  });

  it('ac2_a room name with surrounding whitespace is trimmed', async () => {
    const res = await roomsSvc.create({ name: '  Room B  ' }, operatorPrincipal(operator));
    createdRoomIds.add(res.id);
    expect(res.name).toBe('Room B');
  });
});

describe('ac3_edit a room (AC-3)', () => {
  it('ac3_updates name, audit room.updated with before/after', async () => {
    const id = await makeRoom({ name: 'Old Room' });
    const res = await roomsSvc.update(id, { name: 'New Room' }, operatorPrincipal(operator));
    expect(res.name).toBe('New Room');

    const audit = await auditFor('rooms', id, 'room.updated');
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as Record<string, unknown>).name).toBe('Old Room');
    expect((audit[0]!.after as Record<string, unknown>).name).toBe('New Room');
  });

  it('ac3_a no-op room edit writes neither a row change nor an audit', async () => {
    const id = await makeRoom({ name: 'SameRoom' });
    const before = await sql`select updated_at from public.rooms where id = ${id}`;
    await roomsSvc.update(id, { name: 'SameRoom' }, operatorPrincipal(operator));
    const after = await sql`select updated_at from public.rooms where id = ${id}`;
    expect(after[0]!.updated_at).toEqual(before[0]!.updated_at);
    expect((await auditFor('rooms', id, 'room.updated')).length).toBe(0);
  });

  it('ac3_editing a missing room id ⇒ NotFound, no audit', async () => {
    const ghost = crypto.randomUUID();
    await expect(roomsSvc.update(ghost, { name: 'x' }, operatorPrincipal(operator))).rejects.toThrow();
    expect((await sql`select 1 from public.audit_log where entity='rooms' and entity_id=${ghost}`).length).toBe(0);
  });
});

describe('ac4_ac5_ac6_deactivate / list / reactivate a room (AC-4, AC-5, AC-6, D-1)', () => {
  it('ac4_deactivate a room sets active=false, row still present, audit room.deactivated', async () => {
    const id = await makeRoom();
    const res = await roomsSvc.deactivate(id, operatorPrincipal(operator));
    expect(res.active).toBe(false);
    const rows = await sql`select active from public.rooms where id = ${id}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.active).toBe(false);
    const audit = await auditFor('rooms', id, 'room.deactivated');
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as Record<string, unknown>).active).toBe(true);
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(false);
  });

  it('ac5_status filter for rooms (active excludes deactivated; inactive includes; all includes both)', async () => {
    const activeId = await makeRoom({ name: `RActive ${crypto.randomUUID()}` });
    const inactiveId = await makeRoom({ name: `RInactive ${crypto.randomUUID()}` });
    await roomsSvc.deactivate(inactiveId, operatorPrincipal(operator));

    expect((await roomsSvc.list('active')).rooms.map((r) => r.id)).toContain(activeId);
    expect((await roomsSvc.list('active')).rooms.map((r) => r.id)).not.toContain(inactiveId);
    expect((await roomsSvc.list('inactive')).rooms.map((r) => r.id)).toContain(inactiveId);
    const allIds = (await roomsSvc.list('all')).rooms.map((r) => r.id);
    expect(allIds).toContain(activeId);
    expect(allIds).toContain(inactiveId);
  });

  it('ac6_reactivate a room sets active=true, audit room.reactivated, reappears in active list', async () => {
    const id = await makeRoom({ name: `RReact ${crypto.randomUUID()}` });
    await roomsSvc.deactivate(id, operatorPrincipal(operator));
    const res = await roomsSvc.reactivate(id, operatorPrincipal(operator));
    expect(res.active).toBe(true);
    expect((await auditFor('rooms', id, 'room.reactivated')).length).toBe(1);
    expect((await roomsSvc.list('active')).rooms.map((r) => r.id)).toContain(id);
  });
});

// === EDGE CASES ============================================================

describe('edge3_duplicate resource names are allowed (EDGE-3, D-3)', () => {
  it('edge3_two providers with the SAME name are created as distinct id rows (no unique collision)', async () => {
    const name = `Dup Provider ${crypto.randomUUID()}`;
    const a = await makeProvider({ name });
    const b = await makeProvider({ name });
    expect(a).not.toBe(b);
    const rows = await sql`select id from public.providers where name = ${name}`;
    expect(rows.length).toBe(2);
  });

  it('edge3_two rooms with the SAME name are created as distinct id rows (no unique collision)', async () => {
    const name = `Dup Room ${crypto.randomUUID()}`;
    const a = await makeRoom({ name });
    const b = await makeRoom({ name });
    expect(a).not.toBe(b);
    const rows = await sql`select id from public.rooms where name = ${name}`;
    expect(rows.length).toBe(2);
  });
});

describe('edge2_invalid provider category rejected, no row (EDGE-2)', () => {
  it('edge2_a category outside {hair,nail,facial,wellness} fails Zod', () => {
    expect(
      CreateProviderRequest.safeParse({ name: 'Bad', category: 'massage' }).success,
    ).toBe(false);
  });

  it('edge2_DB enum independently rejects an invalid category (defence in depth)', async () => {
    await expect(
      sql`insert into public.providers (name, category) values ('DbCheck', 'massage')`,
    ).rejects.toThrow();
  });
});

describe('edge4_blank / missing name rejected, no row (EDGE-4)', () => {
  it('edge4_a blank provider name is rejected', () => {
    expect(CreateProviderRequest.safeParse({ name: '   ', category: 'hair' }).success).toBe(false);
  });
  it('edge4_a missing provider name is rejected', () => {
    expect(CreateProviderRequest.safeParse({ category: 'hair' }).success).toBe(false);
  });
  it('edge4_a blank room name is rejected', () => {
    expect(CreateRoomRequest.safeParse({ name: '   ' }).success).toBe(false);
  });
  it('edge4_a missing room name is rejected', () => {
    expect(CreateRoomRequest.safeParse({}).success).toBe(false);
  });
  it('edge4_DB CHECK independently rejects a blank provider name (defence in depth)', async () => {
    await expect(
      sql`insert into public.providers (name, category) values ('   ', 'hair')`,
    ).rejects.toThrow();
  });
  it('edge4_DB CHECK independently rejects a blank room name (defence in depth)', async () => {
    await expect(sql`insert into public.rooms (name) values ('   ')`).rejects.toThrow();
  });
});

describe('update_dto_at_least_one_field (UpdateProviderRequest)', () => {
  it('an empty provider patch is rejected (at least one field required)', () => {
    expect(UpdateProviderRequest.safeParse({}).success).toBe(false);
  });
});
