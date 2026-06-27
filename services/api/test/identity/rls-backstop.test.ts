import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { makeTestUser, deleteAllTestUsers, type TestUser } from '../helpers/supabase-test-users.js';

let sql: postgres.Sql;
let motherA: TestUser;
let motherB: TestUser;
let adminUser: TestUser;

beforeAll(async () => {
  sql = makeSql();
  [motherA, motherB, adminUser] = await Promise.all([
    makeTestUser('mother'),
    makeTestUser('mother'),
    makeTestUser('admin'),
  ]);
}, 60_000);

afterAll(async () => {
  await deleteAllTestUsers();
  await sql.end();
}, 60_000);

const claimsFor = (u: TestUser) => ({
  sub: u.id,
  role: 'authenticated',
  app_metadata: { role: u.role },
});

describe('public.app_role() helper (this story creates it)', () => {
  it('returns the JWT app_metadata.role for the current claims', async () => {
    const role = await asAuthenticated(sql, claimsFor(adminUser), async (tx) => {
      const r = await tx`select public.app_role() as role`;
      return r[0]!.role as string;
    });
    expect(role).toBe('admin');
  });
});

describe('RLS backstop on public.users — un-scoped query cannot leak across tenants (EDGE-1/D-3)', () => {
  it('edge1_motherA SELECT * FROM users returns ONLY her own row (no app-layer WHERE)', async () => {
    const ids = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      // deliberately NO where clause — relying purely on the RLS backstop
      const rows = await tx`select id from public.users`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toEqual([motherA.id]);
    expect(ids).not.toContain(motherB.id);
  });

  it('edge1_a deliberate by-id fetch for a FOREIGN mother returns zero rows (not the row)', async () => {
    const rows = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      return tx`select id, email from public.users where id = ${motherB.id}`;
    });
    expect(rows.length).toBe(0); // RLS denies — knowing a valid id is never enough
  });

  it('ac4_admin can read across users via the staff-management policy', async () => {
    const count = await asAuthenticated(sql, claimsFor(adminUser), async (tx) => {
      const rows = await tx`select id from public.users where id in (${motherA.id}, ${motherB.id})`;
      return rows.length;
    });
    expect(count).toBe(2);
  });

  it('ac1_a mother CANNOT read across users even by listing both ids', async () => {
    const rows = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      return tx`select id from public.users where id in (${motherA.id}, ${motherB.id})`;
    });
    expect(rows.map((r) => r.id)).toEqual([motherA.id]); // only her own, never motherB
  });
});
