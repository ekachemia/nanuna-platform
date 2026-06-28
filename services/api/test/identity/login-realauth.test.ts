import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { IdentityService } from '../../src/modules/identity/identity.service.js';
import { withAuthRetry } from '../helpers/retry.js';

// ---------------------------------------------------------------------------
// us_mother_login — the ONE-TO-TWO REAL Supabase-Auth (GoTrue) integration
// tests. Everything logic-level is covered deterministically in login.test.ts
// with the in-memory fake; these prove the live wiring end-to-end against the
// real GoTrue. They are kept SEQUENTIAL ({ sequential: true }) and each live
// auth call is wrapped in withAuthRetry so a transient 429 backs off + retries
// instead of flaking. Unique emails + admin.deleteUser teardown.
// ---------------------------------------------------------------------------

const PASSWORD = 'Corr3ct!Horse';

let sql: postgres.Sql;
let admin: SupabaseClient;
let svc: IdentityService;
const createdUserIds = new Set<string>();

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} not set — check services/api/.env`);
  return v;
}
function adminClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
function uniqueEmail(tag: string): string {
  return `realauth_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
}

beforeAll(() => {
  sql = makeSql();
  admin = adminClient();
  // Real service: real admin client + the default (real) anon factory.
  svc = new IdentityService(createDbClient(), adminClient());
}, 60_000);

afterAll(async () => {
  const ids = [...createdUserIds];
  if (ids.length) {
    await sql`delete from public.audit_log where actor_user_id in ${sql(ids)}`;
  }
  await Promise.all(
    ids.map((id) => admin.auth.admin.deleteUser(id).then(() => undefined, () => undefined)),
  );
  await sql.end();
}, 60_000);

describe.sequential('us_mother_login — REAL Supabase Auth happy paths', () => {
  it('real_create_confirm_signin_issues_session', async () => {
    const email = uniqueEmail('signin');
    const { data, error } = await withAuthRetry(() =>
      admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true }),
    );
    if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
    createdUserIds.add(data.user.id);

    const res = await withAuthRetry(() => svc.login({ email, password: PASSWORD }));
    expect(res.status).toBe('authenticated');
    if (res.status === 'authenticated') {
      // A real, signed GoTrue JWT carrying the principal (sub = mother_id, §3).
      expect(res.session.accessToken.split('.').length).toBe(3);
      expect(res.session.user.id).toBe(data.user.id);
    }
  });

  it('real_recovery_token_resets_password_end_to_end', async () => {
    const email = uniqueEmail('reset');
    const { data, error } = await withAuthRetry(() =>
      admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true }),
    );
    if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
    createdUserIds.add(data.user.id);

    // The emailed link's single-use recovery token_hash (server-side generateLink).
    const { data: link, error: linkErr } = await withAuthRetry(() =>
      admin.auth.admin.generateLink({ type: 'recovery', email }),
    );
    if (linkErr || !link) throw new Error(`generateLink(recovery) failed: ${linkErr?.message}`);
    const tokenHash = link.properties?.hashed_token;
    expect(tokenHash).toBeTruthy();

    const newPassword = 'Brand-New-Real-1';
    const res = await withAuthRetry(() =>
      svc.resetPassword({ tokenHash: tokenHash!, password: newPassword }),
    );
    expect(res.status).toBe('password_updated');

    // The new password works against real GoTrue.
    const login = await withAuthRetry(() => svc.login({ email, password: newPassword }));
    expect(login.status).toBe('authenticated');
  });
});
