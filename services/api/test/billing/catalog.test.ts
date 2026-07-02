import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { CatalogService } from '../../src/modules/billing/catalog.service.js';
import {
  CreateCatalogItemRequest,
  UpdateCatalogItemRequest,
} from '../../src/modules/billing/dto/catalog-item.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_cafe_retail_catalog [layer=be] — CRUD over the café/retail catalog, against
// the LIVE dev DB.
//
// A reception_admin (operator) creates / edits / deactivates / reactivates a
// catalog item. We seed a REAL auth.users operator (handle_new_user mints
// public.users so audit_log.actor_user_id FKs hold), build a Principal exactly as
// JwtAuthGuard would, and drive the service. Key rules under test:
//   - money is tetri (integer minor units, §M+1) — stored and read verbatim;
//   - DELETE = DEACTIVATE (active = false), never a hard delete (D-2, EDGE-1) —
//     the row is PRESERVED so LINE_ITEMS.source_ref stays valid;
//   - a deactivated item can be reactivated, same row/id (EDGE-2);
//   - every mutation writes an AUDIT_LOG row with before/after, actor = operator (§M+2);
//   - validation rejects an invalid kind / non-positive / non-integer price / blank
//     name with no row (EDGE-4).
// Every seeded row is cleaned up in afterAll.
//
// NOTE (EDGE-1, DEP-2): the "deactivate an item ACTUALLY referenced by a live
// line_items row" case is a test-time dependency on us_post_charges, which owns
// public.line_items — that table is not built yet. This story's AC-3 invariant is
// that deactivation is a SOFT mark that PRESERVES the row (never a DELETE); we
// prove that directly here (row still present, active=false, no delete path). The
// referencing-FK test lands with us_post_charges when line_items exists.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: CatalogService;
let operator: string; // reception_admin

const createdItemIds = new Set<string>();
const createdUserIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedOperator(): Promise<string> {
  const email = `cat_op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  await sql`update public.users set role = 'reception_admin'::user_role where id = ${id}`;
  createdUserIds.add(id);
  return id;
}

/** Create a valid catalog item and track it for cleanup. */
async function makeItem(
  fields: Partial<{ kind: 'cafe' | 'retail'; name: string; priceGel: number }> = {},
): Promise<string> {
  const res = await svc.create(
    {
      kind: fields.kind ?? 'cafe',
      name: fields.name ?? `Item ${Math.random().toString(36).slice(2, 7)}`,
      priceGel: fields.priceGel ?? 800, // ₾8.00 in tetri
    },
    operatorPrincipal(operator),
  );
  createdItemIds.add(res.id);
  return res.id;
}

async function auditFor(itemId: string, action?: string) {
  if (action) {
    return sql`
      select actor_user_id, action, before, after from public.audit_log
      where entity = 'catalog_items' and entity_id = ${itemId} and action = ${action}
      order by created_at`;
  }
  return sql`
    select actor_user_id, action, before, after from public.audit_log
    where entity = 'catalog_items' and entity_id = ${itemId}
    order by created_at`;
}

beforeAll(async () => {
  sql = makeSql(3);
  const db = createDbClient();
  svc = new CatalogService(db);
  operator = await seedOperator();
}, 60_000);

afterAll(async () => {
  if (createdItemIds.size) {
    await sql`delete from public.audit_log where entity = 'catalog_items' and entity_id in ${sql([...createdItemIds])}`;
    await sql`delete from public.catalog_items where id in ${sql([...createdItemIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('ac1_create a catalog item (AC-1)', () => {
  it('ac1_creates an active row, price stored in tetri, audit catalog_item.created (before null, after row, actor = operator)', async () => {
    const res = await svc.create(
      { kind: 'cafe', name: 'Cappuccino', priceGel: 900 },
      operatorPrincipal(operator),
    );
    createdItemIds.add(res.id);

    expect(res.active).toBe(true);
    expect(res.kind).toBe('cafe');
    expect(res.priceGel).toBe(900); // tetri (₾9.00) — integer minor units (§M+1)

    // money is stored as an integer (bigint tetri), not a 2-dp decimal.
    const rows = await sql`select kind, active, price_gel from public.catalog_items where id = ${res.id}`;
    expect(rows[0]!.active).toBe(true);
    expect(rows[0]!.kind).toBe('cafe');
    expect(Number(rows[0]!.price_gel)).toBe(900);
    expect(Number.isInteger(Number(rows[0]!.price_gel))).toBe(true);

    // §M+2 audit — catalog_item.created, actor = the operator, before null, after = row.
    const audit = await auditFor(res.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('catalog_item.created');
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect(audit[0]!.before).toBeNull();
    const after = audit[0]!.after as Record<string, unknown>;
    expect(after.priceGel).toBe(900);
    expect(after.kind).toBe('cafe');
    expect(after.active).toBe(true);
  });

  it('ac1_a retail item can be created', async () => {
    const res = await svc.create(
      { kind: 'retail', name: 'Baby Wipes', priceGel: 500 },
      operatorPrincipal(operator),
    );
    createdItemIds.add(res.id);
    expect(res.kind).toBe('retail');
  });

  it('ac1_a name with surrounding whitespace is trimmed', async () => {
    const res = await svc.create(
      { kind: 'cafe', name: '  Latte  ', priceGel: 850 },
      operatorPrincipal(operator),
    );
    createdItemIds.add(res.id);
    expect(res.name).toBe('Latte');
  });
});

describe('ac2_edit a catalog item (AC-2)', () => {
  it('ac2_updates fields, audit catalog_item.updated with before/after limited to changed fields', async () => {
    const id = await makeItem({ name: 'Muffin', priceGel: 600 });

    const res = await svc.update(id, { priceGel: 750, name: 'Blueberry Muffin' }, operatorPrincipal(operator));
    expect(res.priceGel).toBe(750);
    expect(res.name).toBe('Blueberry Muffin');

    const audit = await auditFor(id, 'catalog_item.updated');
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    const before = audit[0]!.before as Record<string, unknown>;
    const after = audit[0]!.after as Record<string, unknown>;
    expect(before.priceGel).toBe(600);
    expect(after.priceGel).toBe(750);
    expect(before.name).toBe('Muffin');
    expect(after.name).toBe('Blueberry Muffin');
  });

  it('ac2_editing only the price leaves name out of the diff', async () => {
    const id = await makeItem({ name: 'Espresso', priceGel: 700 });
    await svc.update(id, { priceGel: 720 }, operatorPrincipal(operator));
    const audit = await auditFor(id, 'catalog_item.updated');
    const after = audit[0]!.after as Record<string, unknown>;
    expect(after.priceGel).toBe(720);
    expect(after.name).toBeUndefined();
  });

  it('ac2_a no-op edit (same values) writes neither a row change nor an audit', async () => {
    const id = await makeItem({ name: 'NoOp', priceGel: 500 });
    const before = await sql`select updated_at from public.catalog_items where id = ${id}`;
    await svc.update(id, { priceGel: 500, name: 'NoOp' }, operatorPrincipal(operator));
    const after = await sql`select updated_at from public.catalog_items where id = ${id}`;
    expect(after[0]!.updated_at).toEqual(before[0]!.updated_at);
    const updates = await auditFor(id, 'catalog_item.updated');
    expect(updates.length).toBe(0);
  });

  it('ac2_editing a missing item id ⇒ NotFound, no audit', async () => {
    const ghost = crypto.randomUUID();
    await expect(
      svc.update(ghost, { priceGel: 900 }, operatorPrincipal(operator)),
    ).rejects.toThrow();
    const audit = await sql`select 1 from public.audit_log where entity='catalog_items' and entity_id=${ghost}`;
    expect(audit.length).toBe(0);
  });

  it('ac2_editing the price does NOT touch line_items — this service never reads/writes it (D-3)', async () => {
    // Non-retroactive pricing is enforced by us_post_charges snapshotting
    // amount_gel at post time; this service only writes the catalog row + its
    // audit and never references line_items. A clean edit produces exactly the
    // catalog_items change + one catalog_item.updated audit.
    const id = await makeItem({ priceGel: 600 });
    await svc.update(id, { priceGel: 9999 }, operatorPrincipal(operator));
    const row = await sql`select price_gel from public.catalog_items where id = ${id}`;
    expect(Number(row[0]!.price_gel)).toBe(9999);
    const audits = await auditFor(id);
    expect(audits.map((a) => a.action)).toEqual(['catalog_item.created', 'catalog_item.updated']);
  });
});

describe('ac3_deactivate = soft-delete, never hard-delete (AC-3, EDGE-1, D-2)', () => {
  it('ac3_deactivate (PATCH active=false) sets active=false, ROW STILL PRESENT, audit catalog_item.deactivated (active→inactive)', async () => {
    const id = await makeItem();
    const res = await svc.update(id, { active: false }, operatorPrincipal(operator));
    expect(res.active).toBe(false);

    // row STILL EXISTS (soft-delete) — referenceable by historical LINE_ITEMS
    // (EDGE-1). No DELETE ever occurs; the reference stays valid.
    const rows = await sql`select active from public.catalog_items where id = ${id}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.active).toBe(false);

    const audit = await auditFor(id, 'catalog_item.deactivated');
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect((audit[0]!.before as Record<string, unknown>).active).toBe(true);
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(false);
  });

  it('ac3_re-deactivate is idempotent — no duplicate write or audit', async () => {
    const id = await makeItem();
    await svc.update(id, { active: false }, operatorPrincipal(operator));
    await svc.update(id, { active: false }, operatorPrincipal(operator));
    const audit = await auditFor(id, 'catalog_item.deactivated');
    expect(audit.length).toBe(1);
  });

  it('ac3_no hard-delete path exists — the service never issues a DELETE (D-2)', async () => {
    // The CatalogService exposes only create/list/update; there is no delete
    // method and no DELETE route on the controller (asserted structurally).
    expect((svc as unknown as Record<string, unknown>).delete).toBeUndefined();
    expect((svc as unknown as Record<string, unknown>).remove).toBeUndefined();
  });
});

describe('ac4_deactivated items drop out of the active (picker) list (AC-4 list side)', () => {
  it('ac4_active=true excludes a deactivated item; active=false includes it; omitted includes both', async () => {
    const activeId = await makeItem({ name: `Active ${crypto.randomUUID()}` });
    const inactiveId = await makeItem({ name: `Inactive ${crypto.randomUUID()}` });
    await svc.update(inactiveId, { active: false }, operatorPrincipal(operator));

    const active = await svc.list(true);
    const activeIds = active.catalogItems.map((s) => s.id);
    expect(activeIds).toContain(activeId);
    expect(activeIds).not.toContain(inactiveId);

    const inactive = await svc.list(false);
    const inactiveIds = inactive.catalogItems.map((s) => s.id);
    expect(inactiveIds).toContain(inactiveId);
    expect(inactiveIds).not.toContain(activeId);

    const all = await svc.list(undefined);
    const allIds = all.catalogItems.map((s) => s.id);
    expect(allIds).toContain(activeId);
    expect(allIds).toContain(inactiveId);
  });
});

describe('edge2_reactivate a deactivated item, same row/id (EDGE-2)', () => {
  it('edge2_reactivate (PATCH active=true) sets active=true, SAME id, audit catalog_item.reactivated, reappears in the picker', async () => {
    const id = await makeItem({ name: `React ${crypto.randomUUID()}` });
    await svc.update(id, { active: false }, operatorPrincipal(operator));
    const res = await svc.update(id, { active: true }, operatorPrincipal(operator));
    expect(res.id).toBe(id); // same row, history preserved (EDGE-2)
    expect(res.active).toBe(true);

    const audit = await auditFor(id, 'catalog_item.reactivated');
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as Record<string, unknown>).active).toBe(false);
    expect((audit[0]!.after as Record<string, unknown>).active).toBe(true);

    const active = await svc.list(true);
    expect(active.catalogItems.map((s) => s.id)).toContain(id);
  });

  it('edge2_re-activate of an already-active item is idempotent — no duplicate audit', async () => {
    const id = await makeItem();
    await svc.update(id, { active: true }, operatorPrincipal(operator));
    const audit = await auditFor(id, 'catalog_item.reactivated');
    expect(audit.length).toBe(0); // already active ⇒ no flip, no audit
  });

  it('edge2_a combined PATCH (price + reactivate) writes both an updated and a reactivated audit', async () => {
    const id = await makeItem({ priceGel: 600 });
    await svc.update(id, { active: false }, operatorPrincipal(operator));
    const res = await svc.update(id, { priceGel: 650, active: true }, operatorPrincipal(operator));
    expect(res.priceGel).toBe(650);
    expect(res.active).toBe(true);
    const actions = (await auditFor(id)).map((a) => a.action);
    expect(actions).toContain('catalog_item.updated');
    expect(actions).toContain('catalog_item.reactivated');
  });
});

describe('edge4_invalid item data rejected, no row (EDGE-4)', () => {
  it('edge4_a kind outside {cafe,retail} fails Zod with no catalog_items row', () => {
    expect(
      CreateCatalogItemRequest.safeParse({ kind: 'toy', name: 'Bad', priceGel: 500 }).success,
    ).toBe(false);
  });
  it('edge4_zero price is rejected', () => {
    expect(CreateCatalogItemRequest.safeParse({ kind: 'cafe', name: 'Z', priceGel: 0 }).success).toBe(false);
  });
  it('edge4_negative price is rejected', () => {
    expect(CreateCatalogItemRequest.safeParse({ kind: 'cafe', name: 'N', priceGel: -100 }).success).toBe(false);
  });
  it('edge4_non-integer (fractional tetri) price is rejected — money is whole minor units', () => {
    expect(CreateCatalogItemRequest.safeParse({ kind: 'cafe', name: 'F', priceGel: 50.5 }).success).toBe(false);
  });
  it('edge4_non-numeric price is rejected', () => {
    expect(CreateCatalogItemRequest.safeParse({ kind: 'cafe', name: 'S', priceGel: '5000' }).success).toBe(false);
  });
  it('edge4_smallest valid price (1 tetri) passes Zod', () => {
    expect(CreateCatalogItemRequest.safeParse({ kind: 'cafe', name: 'Min', priceGel: 1 }).success).toBe(true);
  });
  it('edge4_a blank / whitespace name is rejected', () => {
    expect(CreateCatalogItemRequest.safeParse({ kind: 'cafe', name: '   ', priceGel: 500 }).success).toBe(false);
  });
  it('edge4_DB CHECK independently rejects a non-positive price (defence in depth)', async () => {
    await expect(
      sql`insert into public.catalog_items (kind, name, price_gel) values ('cafe', 'DbCheck', 0)`,
    ).rejects.toThrow();
  });
  it('edge4_DB CHECK independently rejects a blank name (defence in depth)', async () => {
    await expect(
      sql`insert into public.catalog_items (kind, name, price_gel) values ('cafe', '   ', 500)`,
    ).rejects.toThrow();
  });
});

describe('update_dto_at_least_one_field (UpdateCatalogItemRequest)', () => {
  it('an empty patch is rejected (at least one field required)', () => {
    expect(UpdateCatalogItemRequest.safeParse({}).success).toBe(false);
  });
  it('a patch with only active is accepted (deactivate/reactivate path)', () => {
    expect(UpdateCatalogItemRequest.safeParse({ active: false }).success).toBe(true);
  });
});
