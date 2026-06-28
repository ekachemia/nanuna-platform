import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { IdentityService } from '../../src/modules/identity/identity.service.js';
import { LoginRequest } from '../../src/modules/identity/dto/login.dto.js';
import { makeFakeSupabaseAuth, type FakeSupabaseAuth } from '../helpers/fake-supabase-auth.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';

// ---------------------------------------------------------------------------
// us_mother_login [layer=be] — LOGIC-LEVEL login / lockout / reset tests.
//
// Auth strategy (reusable seam): Supabase Auth (GoTrue) is FAKED in-memory via
// makeFakeSupabaseAuth() — no network — so these tests are deterministic and
// never flake on live GoTrue 429 rate-limits. The lockout counter + audit rows
// are OUR Postgres (public.login_attempts / audit_log), so we still drive the
// real dev DB for those facts; only the auth call is faked. The IdentityService
// takes the fake as BOTH the admin client (SUPABASE_ADMIN) and the anon-client
// factory (3rd ctor arg) so signIn / verifyOtp / updateUser route through it.
//
// REAL GoTrue is covered separately by the serialized login-realauth.test.ts.
// ---------------------------------------------------------------------------

const PASSWORD = 'Corr3ct!Horse';
const LOCK_THRESHOLD = 5;

let sql: postgres.Sql;
const createdUserIds = new Set<string>();

function uniqueEmail(tag: string): string {
  return `login_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
}

/**
 * Seed a REAL auth.users row via SQL (trigger mints public.users — gives a real
 * FK target for login_attempts / audit_log) AND register the same id in the fake
 * auth store with the matching id (so signIn / verifyOtp resolve it). Zero GoTrue
 * network calls. Tracked for teardown.
 */
async function makeUser(
  fake: FakeSupabaseAuth,
  tag: string,
  opts: { verified?: boolean } = {},
): Promise<{ id: string; email: string }> {
  const email = uniqueEmail(tag);
  const id = await seedAuthUser(sql, email);
  fake.addUser({ id, email, password: PASSWORD, emailConfirmed: opts.verified ?? true, role: 'mother' });
  createdUserIds.add(id);
  return { id, email };
}

async function auditActions(userId: string): Promise<string[]> {
  const rows = await sql<{ action: string }[]>`
    select action from public.audit_log where actor_user_id = ${userId} order by created_at`;
  return rows.map((r) => r.action);
}
async function attemptRow(userId: string) {
  // postgres-js parses timestamptz to a Date; type it accordingly.
  const rows = await sql<{ failed_count: number; locked_until: Date | null }[]>`
    select failed_count, locked_until from public.login_attempts where user_id = ${userId}`;
  return rows[0] ?? null;
}

let fake: FakeSupabaseAuth;
let svc: IdentityService;

beforeAll(() => {
  sql = makeSql();
}, 60_000);

afterEach(() => {
  // Fresh fake per test keeps the call log + user store isolated.
});

afterAll(async () => {
  const ids = [...createdUserIds];
  if (ids.length) {
    await sql`delete from public.audit_log where actor_user_id in ${sql(ids)}`;
    // Deleting auth.users cascades to public.users + public.login_attempts.
    await deleteAuthUsers(sql, ids);
  }
  await sql.end();
}, 60_000);

/** Build a service whose admin + anon clients are both the given fake. */
function serviceWith(f: FakeSupabaseAuth): IdentityService {
  return new IdentityService(createDbClient(), f.client, () => f.client);
}

describe('us_mother_login — POST /v1/identity/login (auth faked, DB live)', () => {
  it('ac1_successful_login_issues_session_resets_counter_and_audits', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'ac1', { verified: true });

    const res = await svc.login({ email: u.email, password: PASSWORD });

    expect(res.status).toBe('authenticated');
    if (res.status !== 'authenticated') return;
    expect(res.session.accessToken).toBeTruthy();
    expect(res.session.user.id).toBe(u.id);
    expect(res.session.user.role).toBe('mother');

    const row = await attemptRow(u.id);
    expect(row?.failed_count ?? 0).toBe(0);
    expect(row?.locked_until ?? null).toBeNull();

    expect(await auditActions(u.id)).toContain('user.login_succeeded');
  });

  it('ac2_login_refused_until_verified_no_session', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'ac2', { verified: false });

    const res = await svc.login({ email: u.email, password: PASSWORD });

    expect(res.status).toBe('email_unverified');
    if (res.status === 'email_unverified') expect(res.canResend).toBe(true);
    expect((res as { session?: unknown }).session).toBeUndefined();
    // Block-until-verified must run BEFORE any credential check (no session leak).
    expect(fake.calls).not.toContain('signInWithPassword');
  });

  it('ac3_wrong_password_generic_reject_increments_counter_and_audits', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'ac3', { verified: true });

    const res = await svc.login({ email: u.email, password: 'wrong-pass-9' });

    expect(res.status).toBe('invalid_credentials');
    expect((await attemptRow(u.id))?.failed_count).toBe(1);
    expect(await auditActions(u.id)).toContain('user.login_failed');
  });

  it('ac3_unknown_email_same_generic_reject_no_session', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const res = await svc.login({ email: uniqueEmail('ac3_unknown'), password: PASSWORD });
    expect(res.status).toBe('invalid_credentials');
  });

  it('ac4_fifth_failure_locks_15min_and_audits_login_locked_once', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'ac4', { verified: true });

    for (let i = 0; i < LOCK_THRESHOLD - 1; i++) {
      const r = await svc.login({ email: u.email, password: 'nope' });
      expect(r.status).toBe('invalid_credentials');
    }
    let row = await attemptRow(u.id);
    expect(row?.failed_count).toBe(4);
    expect(row?.locked_until ?? null).toBeNull();

    const fifth = await svc.login({ email: u.email, password: 'nope' });
    expect(fifth.status).toBe('locked');
    if (fifth.status === 'locked') {
      expect(fifth.retryAfterSeconds).toBeGreaterThan(14 * 60);
      expect(fifth.retryAfterSeconds).toBeLessThanOrEqual(15 * 60 + 5);
    }
    row = await attemptRow(u.id);
    expect(row?.failed_count).toBe(LOCK_THRESHOLD);
    expect(row?.locked_until ?? null).not.toBeNull();

    const locked = (await auditActions(u.id)).filter((a) => a === 'user.login_locked');
    expect(locked.length).toBe(1);
  });

  it('edge3_correct_password_during_lock_refused_and_lock_not_extended', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'edge3', { verified: true });
    for (let i = 0; i < LOCK_THRESHOLD; i++) {
      await svc.login({ email: u.email, password: 'nope' });
    }
    const lockedAt = await attemptRow(u.id);
    expect(lockedAt?.locked_until).not.toBeNull();
    const callsBefore = fake.calls.filter((c) => c === 'signInWithPassword').length;

    // Correct password during the window is STILL refused as locked (EDGE-3)...
    const res = await svc.login({ email: u.email, password: PASSWORD });
    expect(res.status).toBe('locked');

    // ...the lock is NOT extended (locked_until unchanged, counter unchanged)...
    const afterRow = await attemptRow(u.id);
    expect(afterRow?.locked_until).toStrictEqual(lockedAt?.locked_until);
    expect(afterRow?.failed_count).toBe(lockedAt?.failed_count);
    // ...and signInWithPassword was NOT called (refused before the password check).
    expect(fake.calls.filter((c) => c === 'signInWithPassword').length).toBe(callsBefore);
    const lockedAudits = (await auditActions(u.id)).filter((a) => a === 'user.login_locked');
    expect(lockedAudits.length).toBe(1);
  });

  it('ac4_lock_auto_unlocks_and_success_resets_counter', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'ac4_unlock', { verified: true });
    for (let i = 0; i < LOCK_THRESHOLD; i++) {
      await svc.login({ email: u.email, password: 'nope' });
    }
    expect((await svc.login({ email: u.email, password: PASSWORD })).status).toBe('locked');

    // Simulate the 15-min window elapsing (auto-unlock is lazy: locked_until > now()).
    await sql`update public.login_attempts set locked_until = now() - interval '1 minute' where user_id = ${u.id}`;

    const res = await svc.login({ email: u.email, password: PASSWORD });
    expect(res.status).toBe('authenticated');
    const row = await attemptRow(u.id);
    expect(row?.failed_count).toBe(0);
    expect(row?.locked_until ?? null).toBeNull();
  });

  it('edge4_email_case_and_whitespace_normalized_for_login', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'edge4', { verified: true });
    const parsed = LoginRequest.parse({ email: `  ${u.email.toUpperCase()} `, password: PASSWORD });
    expect(parsed.email).toBe(u.email);

    const res = await svc.login(parsed);
    expect(res.status).toBe('authenticated');
  });

  it('d4_password_never_in_audit_for_login_paths', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'd4', { verified: true });
    await svc.login({ email: u.email, password: PASSWORD }); // success
    await svc.login({ email: u.email, password: 'Secr3tWrong!' }); // failure

    const rows = await sql<{ before: unknown; after: unknown }[]>`
      select before, after from public.audit_log where actor_user_id = ${u.id}`;
    const blob = JSON.stringify(rows);
    expect(blob).not.toContain(PASSWORD);
    expect(blob).not.toContain('Secr3tWrong!');
    expect(blob).not.toMatch(/password|token/i);
  });
});

describe('us_mother_login — POST /v1/identity/forgot-password (auth faked)', () => {
  it('ac5_forgot_password_issues_token_neutral_and_audits_requested', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'ac5', { verified: true });

    const res = await svc.forgotPassword({ email: u.email });
    expect(res.status).toBe('reset_email_sent');
    expect(fake.calls).toContain('resetPasswordForEmail');
    expect(await auditActions(u.id)).toContain('user.password_reset_requested');
  });

  it('edge1_forgot_password_unknown_email_neutral_no_audit', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const res = await svc.forgotPassword({ email: uniqueEmail('edge1_unknown') });
    expect(res.status).toBe('reset_email_sent');
    // No reset email is triggered for a non-existent address.
    expect(fake.calls).not.toContain('resetPasswordForEmail');
  });
});

describe('us_mother_login — POST /v1/identity/reset-password (auth faked)', () => {
  it('ac6_valid_reset_sets_password_clears_lockout_and_audits_completed', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const u = await makeUser(fake, 'ac6', { verified: true });

    // Drive into a lock so we can prove reset clears it.
    for (let i = 0; i < LOCK_THRESHOLD; i++) {
      await svc.login({ email: u.email, password: 'nope' });
    }
    expect((await attemptRow(u.id))?.locked_until).not.toBeNull();

    // The emailed link's single-use token_hash (server-side generateLink recovery).
    const { data } = await fake.client.auth.admin.generateLink({ type: 'recovery', email: u.email });
    const tokenHash = data!.properties!.hashed_token as string;

    const newPassword = 'Brand-New-Pass-1';
    const before = fake.calls.length;
    const res = await svc.resetPassword({ tokenHash, password: newPassword });
    expect(res.status).toBe('password_updated');

    // Reset call SEQUENCE on the fake: verifyOtp(recovery) THEN updateUser.
    const seq = fake.calls.slice(before).filter((c) => c === 'verifyOtp:recovery' || c === 'updateUser');
    expect(seq).toEqual(['verifyOtp:recovery', 'updateUser']);

    // Lockout cleared so she can log in immediately (AC-6).
    const row = await attemptRow(u.id);
    expect(row?.failed_count).toBe(0);
    expect(row?.locked_until ?? null).toBeNull();

    // New password works; audit written.
    const login = await svc.login({ email: u.email, password: newPassword });
    expect(login.status).toBe('authenticated');
    expect(await auditActions(u.id)).toContain('user.password_reset_completed');
  });

  it('ac6_reset_password_min_8_boundary', async () => {
    const { ResetPasswordRequest } = await import('../../src/modules/identity/dto/login.dto.js');
    expect(ResetPasswordRequest.safeParse({ tokenHash: 't', password: '1234567' }).success).toBe(false);
    expect(ResetPasswordRequest.safeParse({ tokenHash: 't', password: '12345678' }).success).toBe(true);
  });

  it('edge2_invalid_recovery_token_no_password_change', async () => {
    fake = makeFakeSupabaseAuth();
    svc = serviceWith(fake);
    const res = await svc.resetPassword({ tokenHash: 'not-a-real-token', password: 'whatever-9' });
    expect(res.status).toBe('expired_or_used');
  });
});
