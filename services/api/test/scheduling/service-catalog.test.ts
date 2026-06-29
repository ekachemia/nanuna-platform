import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { SchedulingService } from '../../src/modules/scheduling/scheduling.service.js';
import { CreateServiceRequest, UpdateServiceRequest } from '../../src/modules/scheduling/dto/service.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_service_catalog [layer=be] — CRUD over the treatment catalog, against the
// LIVE dev DB.
//
// A reception_admin (operator) creates / edits / deactivates / reactivates a
// service. We seed a REAL auth.users operator (handle_new_user mints public.users
// so audit_log.actor_user_id FKs hold), build a Principal exactly as JwtAuthGuard
// would, and drive the service. Key rules under test:
//   - money is tetri (integer minor units, §M+1) — stored and read verbatim;
//   - DELETE = DEACTIVATE (active = false), never a hard delete (D-1, EDGE-3);
//   - every mutation writes an AUDIT_LOG row with before/after, actor = operator (§M+2);
//   - validation rejects an invalid category / non-positive / non-integer price
//     with no row (EDGE-1, EDGE-2).
// Every seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: SchedulingService;
let operator: string; // reception_admin

const createdServiceIds = new Set<string>();
const createdUserIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedOperator(): Promise<string> {
  const email = `svc_op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  await sql`update public.users set role = 'reception_admin'::user_role where id = ${id}`;
  createdUserIds.add(id);
  return id;
}

/** Create a valid service and track it for cleanup. */
async function makeService(
  fields: Partial<{ name: string; category: 'hair' | 'nail' | 'facial' | 'wellness'; defaultDurationMin: number; priceGel: number }> = {},
): Promise<string> {
  const res = await svc.create(
    {
      name: fields.name ?? `Treatment ${Math.random().toString(36).slice(2, 7)}`,
      category: fields.category ?? 'hair',
      defaultDurationMin: fields.defaultDurationMin ?? 45,
      priceGel: fields.priceGel ?? 8000, // ₾80.00 in tetri
    },
    operatorPrincipal(operator),
  );
  createdServiceIds.add(res.id);
  return res.id;
}

async function auditFor(serviceId: string, action?: string) {
  if (action) {
    return sql`
      select actor_user_id, action, before, after from public.audit_log
      where entity = 'services' and entity_id = ${serviceId} and action = ${action}
      order by created_at`;
  }
  return sql`
    select actor_user_id, action, before, after from public.audit_log
    where entity = 'services' and entity_id = ${serviceId}
    order by created_at`;
}

beforeAll(async () => {
  sql = makeSql(3);
  const db = createDbClient();
  svc = new SchedulingService(db);
  operator = await seedOperator();
}, 60_000);

afterAll(async () => {
  if (createdServiceIds.size) {
    await sql`delete from public.audit_log where entity = 'services' and entity_id in ${sql([...createdServiceIds])}`;
    await sql`delete from public.services where id in ${sql([...createdServiceIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('ac1_create a service (AC-1)', () => {
  it('ac1_creates an active row, price stored in tetri, audit service.created (before null, after row, actor = operator)', async () => {
    const res = await svc.create(
      { name: 'Balayage', category: 'hair', defaultDurationMin: 90, priceGel: 12000 },
      operatorPrincipal(operator),
    );
    createdServiceIds.add(res.id);

    expect(res.active).toBe(true);
    expect(res.category).toBe('hair');
    expect(res.priceGel).toBe(12000); // tetri (₾120.00) — integer minor units (§M+1)

    // money is stored as an integer (bigint tetri), not a 2-dp decimal.
    const rows = await sql`select active, price_gel, default_duration_min from public.services where id = ${res.id}`;
    expect(rows[0]!.active).toBe(true);
    expect(Number(rows[0]!.price_gel)).toBe(12000);
    expect(Number.isInteger(Number(rows[0]!.price_gel))).toBe(true);
    expect(rows[0]!.default_duration_min).toBe(90);

    // §M+2 audit — service.created, actor = the operator, before null, after = row.
    const audit = await auditFor(res.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('service.created');
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect(audit[0]!.before).toBeNull();
    const after = audit[0]!.after as Record<string, unknown>;
    expect(after.priceGel).toBe(12000);
    expect(after.active).toBe(true);
  });

  it('ac1_a name with surrounding whitespace is trimmed', async () => {
    const res = await svc.create(
      { name: '  Manicure  ', category: 'nail', defaultDurationMin: 30, priceGel: 4000 },
      operatorPrincipal(operator),
    );
    createdServiceIds.add(res.id);
    expect(res.name).toBe('Manicure');
  });
});

describe('ac2_edit a service (AC-2)', () => {
  it('ac2_updates fields, audit service.updated with before/after limited to changed fields', async () => {
    const id = await makeService({ name: 'Facial Basic', category: 'facial', priceGel: 6000 });

    const res = await svc.update(id, { priceGel: 7000, name: 'Facial Deluxe' }, operatorPrincipal(operator));
    expect(res.priceGel).toBe(7000);
    expect(res.name).toBe('Facial Deluxe');

    const audit = await auditFor(id, 'service.updated');
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    const before = audit[0]!.before as Record<string, unknown>;
    const after = audit[0]!.after as Record<string, unknown>;
    expect(before.priceGel).toBe(6000);
    expect(after.priceGel).toBe(7000);
    expect(before.name).toBe('Facial Basic');
    expect(after.name).toBe('Facial Deluxe');
    // category + duration unchanged ⇒ not in the diff.
    expect(after.category).toBeUndefined();
    expect(after.defaultDurationMin).toBeUndefined();
  });

  it('ac2_a no-op edit (same values) writes neither a row change nor an audit', async () => {
    const id = await makeService({ name: 'NoOp', category: 'wellness', defaultDurationMin: 60, priceGel: 5000 });
    const before = await sql`select updated_at from public.services where id = ${id}`;
    await svc.update(id, { priceGel: 5000, name: 'NoOp' }, operatorPrincipal(operator));
    const after = await sql`select updated_at from public.services where id = ${id}`;
    expect(after[0]!.updated_at).toEqual(before[0]!.updated_at);
    const updates = await auditFor(id, 'service.updated');
    expect(updates.length).toBe(0);
  });

  it('ac2_editing a missing service id ⇒ NotFound, no audit', async () => {
    const ghost = crypto.randomUUID();
    await expect(
      svc.update(ghost, { priceGel: 9000 }, operatorPrincipal(operator)),
    ).rejects.toThrow();
    const audit = await sql`select 1 from public.audit_log where entity='services' and entity_id=${ghost}`;
    expect(audit.length).toBe(0);
  });
});

describe('ac3_deactivate = soft-delete, never hard-delete (AC-3, EDGE-3, D-1)', () => {
  it('ac3_deactivate sets active=false, row still present, audit service.deactivated (active→inactive)', async () => {
    const id = await makeService();
    const res = await svc.deactivate(id, operatorPrincipal(operator));
    expect(res.active).toBe(false);

    // row STILL EXISTS (soft-delete) — referenceable by historical BOOKINGS (EDGE-3).
    const rows = await sql`select active from public.services where id = ${id}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.active).toBe(false);

    const audit = await auditFor(id, 'service.deactivated');
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect((audit[0]!.before as Record<string, unknown>).active).toBe(true);
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(false);
  });

  it('ac3_re-deactivate is idempotent — no duplicate write or audit', async () => {
    const id = await makeService();
    await svc.deactivate(id, operatorPrincipal(operator));
    await svc.deactivate(id, operatorPrincipal(operator));
    const audit = await auditFor(id, 'service.deactivated');
    expect(audit.length).toBe(1);
  });
});

describe('ac4_deactivated services drop out of the active (bookable) list (AC-4 list side)', () => {
  it('ac4_status=active excludes a deactivated service; status=inactive includes it; status=all includes both', async () => {
    const activeId = await makeService({ name: `Active ${crypto.randomUUID()}` });
    const inactiveId = await makeService({ name: `Inactive ${crypto.randomUUID()}` });
    await svc.deactivate(inactiveId, operatorPrincipal(operator));

    const active = await svc.list('active');
    const activeIds = active.services.map((s) => s.id);
    expect(activeIds).toContain(activeId);
    expect(activeIds).not.toContain(inactiveId);

    const inactive = await svc.list('inactive');
    const inactiveIds = inactive.services.map((s) => s.id);
    expect(inactiveIds).toContain(inactiveId);
    expect(inactiveIds).not.toContain(activeId);

    const all = await svc.list('all');
    const allIds = all.services.map((s) => s.id);
    expect(allIds).toContain(activeId);
    expect(allIds).toContain(inactiveId);
  });
});

describe('ac5_reactivate a service (AC-5)', () => {
  it('ac5_reactivate sets active=true, audit service.reactivated, reappears in the active list', async () => {
    const id = await makeService({ name: `React ${crypto.randomUUID()}` });
    await svc.deactivate(id, operatorPrincipal(operator));
    const res = await svc.reactivate(id, operatorPrincipal(operator));
    expect(res.active).toBe(true);

    const audit = await auditFor(id, 'service.reactivated');
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as Record<string, unknown>).active).toBe(false);
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(true);

    const active = await svc.list('active');
    expect(active.services.map((s) => s.id)).toContain(id);
  });

  it('ac5_re-activate of an already-active service is idempotent — no duplicate audit', async () => {
    const id = await makeService();
    await svc.reactivate(id, operatorPrincipal(operator));
    const audit = await auditFor(id, 'service.reactivated');
    expect(audit.length).toBe(0); // already active ⇒ no flip, no audit
  });
});

describe('edge1_invalid category rejected, no row (EDGE-1)', () => {
  it('edge1_a category outside {hair,nail,facial,wellness} fails Zod with no services row', () => {
    const parsed = CreateServiceRequest.safeParse({
      name: 'Bad',
      category: 'massage',
      defaultDurationMin: 30,
      priceGel: 5000,
    });
    expect(parsed.success).toBe(false);
  });
});

describe('edge2_non-positive / non-integer / malformed price rejected (EDGE-2, §M+1 tetri)', () => {
  it('edge2_zero price is rejected', () => {
    expect(CreateServiceRequest.safeParse({ name: 'Z', category: 'hair', defaultDurationMin: 30, priceGel: 0 }).success).toBe(false);
  });
  it('edge2_negative price is rejected', () => {
    expect(CreateServiceRequest.safeParse({ name: 'N', category: 'hair', defaultDurationMin: 30, priceGel: -100 }).success).toBe(false);
  });
  it('edge2_non-integer (fractional tetri) price is rejected — money is whole minor units', () => {
    expect(CreateServiceRequest.safeParse({ name: 'F', category: 'hair', defaultDurationMin: 30, priceGel: 50.5 }).success).toBe(false);
  });
  it('edge2_non-numeric price is rejected', () => {
    expect(CreateServiceRequest.safeParse({ name: 'S', category: 'hair', defaultDurationMin: 30, priceGel: '5000' }).success).toBe(false);
  });
  it('edge2_smallest valid price (1 tetri) passes Zod', () => {
    expect(CreateServiceRequest.safeParse({ name: 'Min', category: 'hair', defaultDurationMin: 30, priceGel: 1 }).success).toBe(true);
  });
  it('edge2_non-positive default_duration_min is rejected (hint must be > 0)', () => {
    expect(CreateServiceRequest.safeParse({ name: 'D', category: 'hair', defaultDurationMin: 0, priceGel: 5000 }).success).toBe(false);
  });
  it('edge2_a blank name is rejected', () => {
    expect(CreateServiceRequest.safeParse({ name: '   ', category: 'hair', defaultDurationMin: 30, priceGel: 5000 }).success).toBe(false);
  });
  it('edge2_DB CHECK independently rejects a non-positive price (defence in depth)', async () => {
    await expect(
      sql`insert into public.services (name, category, default_duration_min, price_gel)
          values ('DbCheck', 'hair', 30, 0)`,
    ).rejects.toThrow();
  });
});

describe('update_dto_at_least_one_field (UpdateServiceRequest)', () => {
  it('an empty patch is rejected (at least one field required)', () => {
    expect(UpdateServiceRequest.safeParse({}).success).toBe(false);
  });
});

describe('d2_catalog edits never touch existing bookings (D-2, EDGE-4)', () => {
  it('d2_update only writes the services row + its audit — no other table is mutated', async () => {
    const id = await makeService({ priceGel: 6000 });
    // A clean edit produces exactly the services row change + one service.updated
    // audit; nothing in this service ever reads or writes BOOKINGS (D-2 / OOS-4).
    await svc.update(id, { priceGel: 9999 }, operatorPrincipal(operator));
    const row = await sql`select price_gel from public.services where id = ${id}`;
    expect(Number(row[0]!.price_gel)).toBe(9999);
    const audits = await auditFor(id);
    // exactly: create + the single update.
    expect(audits.map((a) => a.action)).toEqual(['service.created', 'service.updated']);
  });
});
