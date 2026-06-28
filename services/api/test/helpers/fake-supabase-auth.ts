import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Deterministic, in-memory fake of the slice of the Supabase auth API that
 * IdentityService uses — NO network. This is the reusable auth test seam for
 * every auth story (us_mother_login, us_mother_signup, …): logic-level tests
 * (login outcome mapping, lockout decisions, reset call sequence) run against
 * this fake so they never hit live GoTrue and never flake on 429 rate-limits.
 *
 * Only the methods the service actually calls are implemented:
 *   - auth.signInWithPassword
 *   - auth.resetPasswordForEmail
 *   - auth.verifyOtp
 *   - auth.updateUser
 *   - auth.admin.createUser / deleteUser / generateLink / getUserById
 *
 * The DB-level facts (login_attempts counter, lockout window, audit rows) are
 * still exercised against the live dev Postgres in the DB tests; only the auth
 * network call is faked. Real GoTrue is covered separately by the serialized
 * login-realauth integration test.
 */

export interface FakeAuthUser {
  id: string;
  email: string;
  password: string;
  emailConfirmed: boolean;
  role?: string;
}

export interface FakeSupabaseAuth {
  client: SupabaseClient;
  /** Calls recorded in order, for asserting the reset call SEQUENCE on the fake. */
  readonly calls: string[];
  /** Seed / inspect the fake's user store. */
  users: Map<string, FakeAuthUser>;
  addUser(u: FakeAuthUser): void;
}

function authError(message: string, status = 400) {
  return { name: 'AuthApiError', message, status } as unknown as Error;
}

/**
 * Build a fake Supabase client. Pass it to `new IdentityService(db, fake.client)`
 * as the SUPABASE_ADMIN dependency. The service also lazily builds anon/recovery
 * clients from env; in fake mode those are routed through the same store via the
 * `anonFactory` the service accepts in tests (see IdentityService constructor).
 */
export function makeFakeSupabaseAuth(): FakeSupabaseAuth {
  const users = new Map<string, FakeAuthUser>();
  const calls: string[] = [];
  /** token_hash -> userId, minted by generateLink(recovery), single-use. */
  const recoveryTokens = new Map<string, string>();
  /** access_token -> userId, minted by a successful verifyOtp(recovery). */
  const recoverySessions = new Map<string, string>();

  function findByEmail(email: string): FakeAuthUser | undefined {
    const norm = email.trim().toLowerCase();
    for (const u of users.values()) if (u.email === norm) return u;
    return undefined;
  }

  const adminApi = {
    async createUser(attrs: { email: string; password: string; email_confirm?: boolean }) {
      calls.push('admin.createUser');
      const email = attrs.email.trim().toLowerCase();
      if (findByEmail(email)) {
        return { data: { user: null }, error: authError('User already registered') };
      }
      const id = `fake-${Math.random().toString(36).slice(2, 12)}`;
      users.set(id, {
        id,
        email,
        password: attrs.password,
        emailConfirmed: attrs.email_confirm ?? false,
        role: 'mother',
      });
      return { data: { user: { id, email, email_confirmed_at: attrs.email_confirm ? new Date().toISOString() : null } }, error: null };
    },
    async deleteUser(id: string) {
      calls.push('admin.deleteUser');
      users.delete(id);
      return { data: {}, error: null };
    },
    async getUserById(id: string) {
      calls.push('admin.getUserById');
      const u = users.get(id);
      if (!u) return { data: { user: null }, error: authError('not found', 404) };
      return {
        data: {
          user: {
            id: u.id,
            email: u.email,
            email_confirmed_at: u.emailConfirmed ? new Date().toISOString() : null,
            app_metadata: { role: u.role ?? 'mother' },
          },
        },
        error: null,
      };
    },
    async generateLink(attrs: { type: string; email: string }) {
      calls.push(`admin.generateLink:${attrs.type}`);
      const u = findByEmail(attrs.email);
      if (!u) return { data: null, error: authError('user not found', 404) };
      const tokenHash = `recovery-${Math.random().toString(36).slice(2, 14)}`;
      if (attrs.type === 'recovery') recoveryTokens.set(tokenHash, u.id);
      return { data: { properties: { hashed_token: tokenHash } }, error: null };
    },
    async updateUserById(id: string, attrs: { password?: string }) {
      calls.push('admin.updateUserById');
      const u = users.get(id);
      if (!u) return { data: { user: null }, error: authError('not found', 404) };
      if (attrs.password) u.password = attrs.password;
      return { data: { user: { id: u.id, email: u.email } }, error: null };
    },
  };

  const auth = {
    admin: adminApi,
    async signInWithPassword(creds: { email: string; password: string }) {
      calls.push('signInWithPassword');
      const u = findByEmail(creds.email);
      if (!u || u.password !== creds.password) {
        return { data: { session: null, user: null }, error: authError('Invalid login credentials', 400) };
      }
      const accessToken = `fake-jwt-${u.id}-${Math.random().toString(36).slice(2, 8)}`;
      return {
        data: {
          session: {
            access_token: accessToken,
            refresh_token: `fake-refresh-${u.id}`,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
          user: { id: u.id, email: u.email, app_metadata: { role: u.role ?? 'mother' } },
        },
        error: null,
      };
    },
    async resetPasswordForEmail(email: string) {
      calls.push('resetPasswordForEmail');
      // Neutral by contract: never reveals whether the email exists.
      void findByEmail(email);
      return { data: {}, error: null };
    },
    async verifyOtp(params: { type: string; token_hash: string }) {
      calls.push(`verifyOtp:${params.type}`);
      const userId = recoveryTokens.get(params.token_hash);
      if (!userId) {
        return { data: { session: null, user: null }, error: authError('Token has expired or is invalid', 401) };
      }
      // Single-use: consume the token, mint a recovery session bound to this fake.
      recoveryTokens.delete(params.token_hash);
      const accessToken = `recovery-jwt-${userId}-${Math.random().toString(36).slice(2, 8)}`;
      recoverySessions.set(accessToken, userId);
      // verifyOtp sets the session internally on this client (real GoTrue does too).
      currentSessionUserId = userId;
      const u = users.get(userId)!;
      return {
        data: {
          session: { access_token: accessToken, refresh_token: `r-${userId}` },
          user: { id: u.id, email: u.email },
        },
        error: null,
      };
    },
    async updateUser(attrs: { password?: string }) {
      calls.push('updateUser');
      // Mirrors real GoTrue: updateUser operates on the session set by the last
      // successful verifyOtp on THIS client. With no recovery session, it fails.
      if (!currentSessionUserId) {
        return { data: { user: null }, error: authError('Auth session missing', 401) };
      }
      const u = users.get(currentSessionUserId);
      if (!u) return { data: { user: null }, error: authError('not found', 404) };
      if (attrs.password) u.password = attrs.password;
      return { data: { user: { id: u.id, email: u.email } }, error: null };
    },
  };

  let currentSessionUserId: string | null = null;

  const client = { auth } as unknown as SupabaseClient;

  return {
    client,
    calls,
    users,
    addUser(u: FakeAuthUser) {
      users.set(u.id, { ...u, email: u.email.trim().toLowerCase() });
    },
  };
}
