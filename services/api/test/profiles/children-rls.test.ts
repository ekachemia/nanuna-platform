import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { makeTestUser, deleteAllTestUsers, type TestUser } from '../helpers/supabase-test-users.js';

// ---------------------------------------------------------------------------
// us_create_child_profile [layer=be] — RLS backstop on public.children (D-3).
//
// The application guard derives mother_id from the session; THIS test proves the
// Postgres RLS backstop independently — a mother running an UN-scoped query (no
// app-layer WHERE) still sees only her own children, and a deliberate by-id fetch
// for another mother's child returns zero rows (knowing a valid id is never
// enough — AC-3 / threat model: cross-tenant read / IDOR).
//
// Rows are seeded via the service-role connection (bypasses RLS) and removed in
// afterAll. asAuthenticated() impersonates the `authenticated` role with real JWT
// claims and ALWAYS rolls back, so the DB is left untouched.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let motherA: TestUser;
let motherB: TestUser;
let operator: TestUser;
let childA: string;
let childB: string;

const claimsFor = (u: TestUser) => ({
  sub: u.id,
  role: 'authenticated',
  app_metadata: { role: u.role },
});

async function seedChild(motherId: string, name: string): Promise<string> {
  const rows = await sql`
    insert into public.children (mother_id, name, date_of_birth)
    values (${motherId}, ${name}, current_date - interval '3 years')
    returning id`;
  return rows[0]!.id as string;
}

beforeAll(async () => {
  sql = makeSql(4);
  [motherA, motherB, operator] = await Promise.all([
    makeTestUser('mother'),
    makeTestUser('mother'),
    makeTestUser('reception_admin'),
  ]);
  childA = await seedChild(motherA.id, 'A-child');
  childB = await seedChild(motherB.id, 'B-child');
}, 60_000);

afterAll(async () => {
  await sql`delete from public.children where id in (${childA}, ${childB})`;
  await deleteAllTestUsers();
  await sql.end();
}, 60_000);

describe('RLS backstop on public.children — cross-tenant read denied (AC-3)', () => {
  it('ac3_motherA un-scoped SELECT * returns ONLY her own child (no app-layer WHERE)', async () => {
    const ids = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      const rows = await tx`select id from public.children`; // deliberately no WHERE
      return rows.map((r) => r.id as string);
    });
    expect(ids).toEqual([childA]);
    expect(ids).not.toContain(childB);
  });

  it('ac3_motherA by-id fetch for motherB’s child returns zero rows (not the row)', async () => {
    const rows = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      return tx`select id, name, allergies from public.children where id = ${childB}`;
    });
    expect(rows.length).toBe(0); // RLS denies — a valid id is never enough
  });

  it('ac1_motherA cannot widen by listing both ids', async () => {
    const rows = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      return tx`select id from public.children where id in (${childA}, ${childB})`;
    });
    expect(rows.map((r) => r.id)).toEqual([childA]);
  });

  it('ac3_an operator (reception_admin) MAY read across mothers per the operator-read policy', async () => {
    const count = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`select id from public.children where id in (${childA}, ${childB})`;
      return rows.length;
    });
    expect(count).toBe(2);
  });

  it('ac1_RLS WITH CHECK blocks a mother inserting a child owned by ANOTHER mother', async () => {
    await expect(
      asAuthenticated(sql, claimsFor(motherA), async (tx) => {
        // forging mother_id = motherB must be denied by the own-row WITH CHECK
        await tx`insert into public.children (mother_id, name, date_of_birth)
                 values (${motherB.id}, 'forged', current_date - interval '1 year')`;
      }),
    ).rejects.toThrow();
  });
});
