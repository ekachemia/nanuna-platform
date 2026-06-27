import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppRole } from '../../src/modules/identity/auth/index.js';

const admin = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
const anon = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_PUBLISHABLE_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false },
  });

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} not set — check services/api/.env`);
  return v;
}

export interface TestUser {
  id: string;
  email: string;
  /** Real, ES256-signed Supabase access token carrying sub + app_metadata.role */
  accessToken: string;
  role: AppRole;
}

const created: string[] = [];

/**
 * Create a real Supabase user with the given app role, sign in, and return a
 * real access token. Track the id for teardown (deleteAllTestUsers()).
 */
export async function makeTestUser(role: AppRole): Promise<TestUser> {
  const a = admin();
  const email = `rbac_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const password = 'Rbac!Test123Pass';
  const { data: cu, error: ce } = await a.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role },
  });
  if (ce || !cu.user) throw new Error(`createUser failed: ${ce?.message}`);
  created.push(cu.user.id);

  const { data: si, error: se } = await anon().auth.signInWithPassword({ email, password });
  if (se || !si.session) throw new Error(`signIn failed: ${se?.message}`);

  return { id: cu.user.id, email, accessToken: si.session.access_token, role };
}

/** Update a user's app_metadata.role, then re-sign-in to mint a fresh token (EDGE-5). */
export async function changeRoleAndReissue(user: TestUser, newRole: AppRole): Promise<TestUser> {
  const a = admin();
  const { error } = await a.auth.admin.updateUserById(user.id, { app_metadata: { role: newRole } });
  if (error) throw new Error(`updateUser failed: ${error.message}`);
  // re-sign-in to get a fresh token carrying the new role
  const { data: si, error: se } = await anon().auth.signInWithPassword({
    email: user.email,
    password: 'Rbac!Test123Pass',
  });
  if (se || !si.session) throw new Error(`re-signIn failed: ${se?.message}`);
  return { ...user, role: newRole, accessToken: si.session.access_token };
}

/** Delete every user created during the suite. Call in afterAll. */
export async function deleteAllTestUsers(): Promise<void> {
  const a = admin();
  await Promise.all(
    created.splice(0).map((id) => a.auth.admin.deleteUser(id).then(() => undefined, () => undefined)),
  );
}
