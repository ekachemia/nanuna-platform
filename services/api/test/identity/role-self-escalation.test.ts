import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { makeSql } from '../helpers/pg.js';

// ---------------------------------------------------------------------------
// SEC-1 regression — stories/us_mother_signup/security.md.
//
// A signed-in mother must NOT be able to escalate her own public.users.role to
// admin / nanuna / reception_admin via the anon/PostgREST path using only the
// publishable key + her JWT. Fixed by 0003_users_role_no_self_escalation.sql:
// the table-wide UPDATE grant on public.users is revoked from authenticated/anon
// and re-granted only on non-privileged columns, so `role` is no longer
// client-writable. Server-side (service_role) role assignment is unaffected.
//
// Runs against the live dev Supabase. Every auth user created here is deleted in
// afterAll (cascade removes public.users).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let admin: SupabaseClient;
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
function anonClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_PUBLISHABLE_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
/** Anon-key client carrying a specific mother's JWT — exactly the SEC-1 attacker path. */
function userClient(accessToken: string): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_PUBLISHABLE_KEY'), {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

interface Mother {
  id: string;
  email: string;
  accessToken: string;
}

/** Create a verified mother (role minted server-side) and sign her in via the publishable key. */
async function makeMother(): Promise<Mother> {
  const email = `sec1_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const password = 'Sec1!Test123Pass';
  const { data: cu, error: ce } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    // No app_metadata.role on purpose — the trigger sets public.users.role='mother'.
  });
  if (ce || !cu.user) throw new Error(`createUser failed: ${ce?.message}`);
  createdUserIds.add(cu.user.id);

  const { data: si, error: se } = await anonClient().auth.signInWithPassword({ email, password });
  if (se || !si.session) throw new Error(`signIn failed: ${se?.message}`);
  return { id: cu.user.id, email, accessToken: si.session.access_token };
}

beforeAll(() => {
  sql = makeSql();
  admin = adminClient();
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

describe('SEC-1 — public.users.role is not client-writable (no self privilege escalation)', () => {
  it('sec1_mother_cannot_escalate_own_role_via_anon_postgrest', async () => {
    const mother = await makeMother();

    // Baseline: trigger minted role='mother'.
    const before = await sql<{ role: string }[]>`
      select role from public.users where id = ${mother.id}`;
    expect(before[0]!.role).toBe('mother');

    // The exploit: own-row UPDATE setting role -> admin via the publishable key + her JWT.
    const res = await userClient(mother.accessToken)
      .from('users')
      .update({ role: 'admin' })
      .eq('id', mother.id)
      .select();

    // Must be REJECTED (permission denied for the role column / table) — never silently applied.
    expect(res.error).not.toBeNull();
    expect(res.data ?? []).toHaveLength(0);

    // Source of truth unchanged.
    const after = await sql<{ role: string }[]>`
      select role from public.users where id = ${mother.id}`;
    expect(after[0]!.role).toBe('mother');
  });

  it('sec1_escalation_blocked_for_every_privileged_target_role', async () => {
    const mother = await makeMother();
    for (const target of ['admin', 'nanuna', 'reception_admin'] as const) {
      const res = await userClient(mother.accessToken)
        .from('users')
        .update({ role: target })
        .eq('id', mother.id)
        .select();
      expect(res.error, `role=${target} must be rejected`).not.toBeNull();
    }
    const after = await sql<{ role: string }[]>`
      select role from public.users where id = ${mother.id}`;
    expect(after[0]!.role).toBe('mother');
  });

  it('sec1_benign_own_row_update_still_succeeds', async () => {
    // The fix must not break legitimate self-service: a non-privileged own-row
    // update (e.g. touching updated_at) still works under the own-row policy.
    const mother = await makeMother();
    const res = await userClient(mother.accessToken)
      .from('users')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', mother.id)
      .select();
    expect(res.error).toBeNull();
    expect(res.data ?? []).toHaveLength(1);
  });

  it('sec1_server_side_role_assignment_still_works', async () => {
    // service_role bypasses RLS + retains full table rights — the server must
    // still be able to set role (trigger / admin staff-management path).
    const mother = await makeMother();
    await sql`update public.users set role = 'nanuna' where id = ${mother.id}`;
    const after = await sql<{ role: string }[]>`
      select role from public.users where id = ${mother.id}`;
    expect(after[0]!.role).toBe('nanuna');
  });
});
