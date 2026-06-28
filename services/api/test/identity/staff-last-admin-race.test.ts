import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { StaffService } from '../../src/modules/identity/staff.service.js';
import { makeFakeSupabaseAuth, type FakeSupabaseAuth } from '../helpers/fake-supabase-auth.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';

// ---------------------------------------------------------------------------
// us_staff_accounts EDGE-4 / D-5 / RISK-2 — the LAST-ADMIN guard must serialize
// on the admin SET, not on one arbitrary row. The cross-demotion race (admin A
// demoting B while B demotes A) lock DIFFERENT rows if you lock only the target,
// never block, both read count=2, both commit → ZERO admins (design-review F-1).
//
// This is a test of OUR Postgres logic against the LIVE dev DB with REAL parallel
// transactions (writing-concurrency-tests: real txns, not mocks). The Supabase
// auth call is faked (no network → no GoTrue flake); the race lives entirely in
// the admin-set lock + count + demote in StaffService.changeRole.
//
// Isolation: this file seeds exactly two admins (A, B) and runs in a window where
// they are the only admins. The MANDATORY invariant — count(role='admin') >= 1
// after both settle — must hold unconditionally. When A and B are the only
// admins, exactly one demotion commits and the other is rejected.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let fake: FakeSupabaseAuth;
let svc: StaffService;
const createdUserIds = new Set<string>();

function uniqueEmail(tag: string): string {
  return `lastadmin_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function seedAdmin(tag: string): Promise<{ id: string; email: string }> {
  const email = uniqueEmail(tag);
  const id = await seedAuthUser(sql, email);
  await sql`update public.users set role = 'admin'::user_role where id = ${id}`;
  fake.addUser({ id, email, password: '', emailConfirmed: true, role: 'admin' });
  createdUserIds.add(id);
  return { id, email };
}

beforeAll(() => {
  // Parallel changeRole txns run over the service's own drizzle pool. This sql
  // handle is for setup/verification only; keep it small under the pooler cap.
  sql = makeSql(2);
  fake = makeFakeSupabaseAuth();
  svc = new StaffService(createDbClient(), fake.client, () => fake.client);
}, 60_000);

afterAll(async () => {
  const ids = [...createdUserIds];
  if (ids.length) {
    await sql`delete from public.audit_log where actor_user_id in ${sql(ids)} or entity_id in ${sql(ids)}`;
    await deleteAuthUsers(sql, ids);
  }
  await sql.end();
}, 60_000);

describe('us_staff_accounts EDGE-4 — cross-demotion under real concurrency', () => {
  it('edge4_cross_demotion_never_reaches_zero_admins', async () => {
    const a = await seedAdmin('A');
    const b = await seedAdmin('B');

    // Precondition for the strict "exactly one wins" assertion: A and B are the
    // ONLY admins right now. (The invariant assertion below holds regardless.)
    const before = await sql<{ n: number }[]>`
      select count(*)::int as n from public.users where role = 'admin'`;
    const onlyTwoAdmins = before[0]!.n === 2;

    // Fire BOTH demotions SIMULTANEOUSLY — A demotes B while B demotes A. With a
    // target-row-only lock these never block and both would commit (zero admins).
    // The admin-SET lock forces them to serialize; the second re-reads the reduced
    // set and is rejected.
    const [resA, resB] = await Promise.all([
      svc.changeRole(b.id, { role: 'nanuna' }, a.id), // A demotes B
      svc.changeRole(a.id, { role: 'nanuna' }, b.id), // B demotes A
    ]);

    // No request errors out (both get a DEFINED outcome, never a 500).
    for (const r of [resA, resB]) {
      expect(['role_changed', 'last_admin_protected']).toContain(r.status);
    }

    // MANDATORY invariant: the org NEVER reaches zero admins.
    const after = await sql<{ n: number }[]>`
      select count(*)::int as n from public.users where role = 'admin'`;
    expect(after[0]!.n).toBeGreaterThanOrEqual(1);

    if (onlyTwoAdmins) {
      // When A and B are the only admins, exactly one demotion commits and the
      // other is rejected — they cannot BOTH succeed (that would be zero admins).
      const successes = [resA, resB].filter((r) => r.status === 'role_changed').length;
      const rejected = [resA, resB].filter((r) => r.status === 'last_admin_protected').length;
      expect(successes).toBe(1);
      expect(rejected).toBe(1);
      // Exactly one of A/B remains an admin.
      expect(after[0]!.n).toBe(1);
    }
  }, 60_000);
});
