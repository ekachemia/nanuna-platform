import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { makeTestUser, deleteAllTestUsers, type TestUser } from '../helpers/supabase-test-users.js';

// ---------------------------------------------------------------------------
// us_cafe_retail_catalog [layer=be] — RLS backstop on public.catalog_items
// (§3, AC-4).
//
// The guard authorizes writes to reception_admin/admin at the app boundary; THIS
// test proves the Postgres RLS backstop independently:
//   - any authenticated user (a mother) MAY read the catalog;
//   - a NON-operator (mother) inserting/updating a catalog item is DENIED by RLS
//     — a leaked mother token cannot tamper with prices (threat model: price
//     tampering, AC-4);
//   - a reception_admin MAY insert + update.
//
// Rows are seeded via the service-role connection (bypasses RLS) and removed in
// afterAll. asAuthenticated() impersonates the `authenticated` role with real JWT
// claims and ALWAYS rolls back, so the DB is left untouched.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let mother: TestUser;
let operator: TestUser;
let seededId: string;

const claimsFor = (u: TestUser) => ({
  sub: u.id,
  role: 'authenticated',
  app_metadata: { role: u.role },
});

beforeAll(async () => {
  sql = makeSql(4);
  [mother, operator] = await Promise.all([
    makeTestUser('mother'),
    makeTestUser('reception_admin'),
  ]);
  const rows = await sql`
    insert into public.catalog_items (kind, name, price_gel)
    values ('cafe', 'RLS Seed', 800)
    returning id`;
  seededId = rows[0]!.id as string;
}, 60_000);

afterAll(async () => {
  await sql`delete from public.catalog_items where id = ${seededId}`;
  await deleteAllTestUsers();
  await sql.end();
}, 60_000);

describe('RLS backstop on public.catalog_items — read open, write operator-only (§3, AC-4)', () => {
  it('ac4_a mother (authenticated) MAY read the catalog', async () => {
    const ids = await asAuthenticated(sql, claimsFor(mother), async (tx) => {
      const rows = await tx`select id from public.catalog_items where id = ${seededId}`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toContain(seededId);
  });

  it('forbidden_a mother INSERTING a catalog item is denied by RLS (price tampering blocked)', async () => {
    await expect(
      asAuthenticated(sql, claimsFor(mother), async (tx) => {
        await tx`insert into public.catalog_items (kind, name, price_gel)
                 values ('cafe', 'Forged', 100)`;
      }),
    ).rejects.toThrow();
  });

  it('forbidden_a mother UPDATING a catalog item price changes ZERO rows (RLS USING hides the row)', async () => {
    // RLS denies an UPDATE for a non-operator by making the row invisible to the
    // UPDATE's USING clause: the statement matches zero rows (no exception), so
    // the price is NOT tampered with. Assert nothing changed.
    const affected = await asAuthenticated(sql, claimsFor(mother), async (tx) => {
      const rows = await tx`update public.catalog_items set price_gel = 1 where id = ${seededId} returning id`;
      return rows.length;
    });
    expect(affected).toBe(0);
  });

  it('forbidden_a mother cannot deactivate (active=false) a catalog item — zero rows (RLS)', async () => {
    const affected = await asAuthenticated(sql, claimsFor(mother), async (tx) => {
      const rows = await tx`update public.catalog_items set active = false where id = ${seededId} returning id`;
      return rows.length;
    });
    expect(affected).toBe(0);
  });

  it('ac1_a reception_admin MAY insert a catalog item at the data layer', async () => {
    const inserted = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`
        insert into public.catalog_items (kind, name, price_gel)
        values ('retail', 'Operator Insert', 400)
        returning id`;
      return rows.length;
    });
    expect(inserted).toBe(1); // (rolled back — no persistence)
  });

  it('ac2_a reception_admin MAY update a catalog item at the data layer', async () => {
    const updated = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`update public.catalog_items set price_gel = 900 where id = ${seededId} returning id`;
      return rows.length;
    });
    expect(updated).toBe(1); // (rolled back — no persistence)
  });
});
