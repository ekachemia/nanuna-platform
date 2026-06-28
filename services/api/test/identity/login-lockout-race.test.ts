import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { IdentityService } from '../../src/modules/identity/identity.service.js';
import { makeFakeSupabaseAuth, type FakeSupabaseAuth } from '../helpers/fake-supabase-auth.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';

// ---------------------------------------------------------------------------
// us_mother_login EDGE-5 — the lockout counter must update ATOMICALLY so that N
// simultaneous wrong-password requests lock the account at EXACTLY N (and never
// skip the lock). This is a test of OUR Postgres logic (public.login_attempts):
// the atomic `UPDATE ... SET failed_count = failed_count + 1 ... RETURNING`
// against the live dev DB with REAL parallel transactions. The Supabase auth
// call is faked to "invalid credentials" (no network → no GoTrue 429 flake) —
// the race lives entirely in our DB increment, not in GoTrue. See
// writing-concurrency-tests: real parallel txns, not mocked-serial calls.
// ---------------------------------------------------------------------------

const PASSWORD = 'Corr3ct!Horse';
const LOCK_THRESHOLD = 5;

let sql: postgres.Sql;
let fake: FakeSupabaseAuth;
let svc: IdentityService;
const createdUserIds = new Set<string>();

function uniqueEmail(tag: string): string {
  return `lockrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
}

/** Seed a real auth.users row (trigger mints public.users) + register in the fake. */
async function makeVerifiedUser(tag: string): Promise<{ id: string; email: string }> {
  const email = uniqueEmail(tag);
  const id = await seedAuthUser(sql, email);
  fake.addUser({ id, email, password: PASSWORD, emailConfirmed: true, role: 'mother' });
  createdUserIds.add(id);
  return { id, email };
}

beforeAll(() => {
  // The N parallel login transactions run over the service's own drizzle pool
  // (createDbClient, max 10) — that is what carries the real concurrency. This
  // `sql` handle is only for verification queries, so keep it small to stay
  // under the shared session-pooler's 15-connection cap.
  sql = makeSql(2);
  fake = makeFakeSupabaseAuth();
  svc = new IdentityService(createDbClient(), fake.client, () => fake.client);
}, 60_000);

afterAll(async () => {
  const ids = [...createdUserIds];
  if (ids.length) {
    await sql`delete from public.audit_log where actor_user_id in ${sql(ids)}`;
    await deleteAuthUsers(sql, ids);
  }
  await sql.end();
}, 60_000);

describe('us_mother_login EDGE-5 — atomic lockout under concurrent failures', () => {
  it('edge5_concurrent_failures_lock_at_exactly_5', async () => {
    const u = await makeVerifiedUser('edge5');

    // Fire N wrong-password logins SIMULTANEOUSLY. If the increment were not
    // atomic, concurrent transactions could read the same pre-image and lose
    // updates (count < N) or fail to lock.
    const N = 8;
    const results = await Promise.all(
      Array.from({ length: N }, () => svc.login({ email: u.email, password: 'wrong-pass' })),
    );

    // The INVARIANT under concurrency (not a scheduling-dependent exact count —
    // see writing-concurrency-tests). Once the lock engages, later-arriving
    // concurrent requests are refused as `locked` WITHOUT incrementing (EDGE-3),
    // so the final count is in [LOCK_THRESHOLD, N] depending on interleaving. The
    // race-bug we MUST catch is a lost/over-counted increment that lets the
    // account slip past the threshold without locking, or double-locks.

    // 1. No request ever authenticates; each gets a DEFINED rejection (not a 500).
    for (const r of results) {
      expect(['invalid_credentials', 'locked']).toContain(r.status);
    }
    // At least one request observed the lock (the burst exceeds the threshold).
    expect(results.some((r) => r.status === 'locked')).toBe(true);

    const rows = await sql<{ failed_count: number; locked_until: Date | null }[]>`
      select failed_count, locked_until from public.login_attempts where user_id = ${u.id}`;
    expect(rows.length).toBe(1);

    // 2. The lock ENGAGED, and the counter neither undershot the threshold (lost
    //    increments would leave it < 5 and unlocked) nor overshot N.
    expect(rows[0]!.locked_until).not.toBeNull(); // lock engaged — never skipped
    expect(rows[0]!.failed_count).toBeGreaterThanOrEqual(LOCK_THRESHOLD);
    expect(rows[0]!.failed_count).toBeLessThanOrEqual(N);

    // 3. user.login_locked written EXACTLY once — the single into-lock transition,
    //    never once-per-over-threshold request (the atomic caused_lock guard).
    const lockedAudits = await sql<{ n: number }[]>`
      select count(*)::int as n from public.audit_log
      where actor_user_id = ${u.id} and action = 'user.login_locked'`;
    expect(lockedAudits[0]!.n).toBe(1);

    expect(N).toBeGreaterThanOrEqual(LOCK_THRESHOLD);
  });
});
