import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { IdentityService } from '../../src/modules/identity/identity.service.js';
import { SignupRequest } from '../../src/modules/identity/dto/signup.dto.js';

// ---------------------------------------------------------------------------
// us_mother_signup [layer=be] — signup + resend against the live dev Supabase.
//
// Uses the repeatable admin API (createUser/generateLink/deleteUser) — NOT plain
// auth.signUp (email-rate-limited + rejects test addresses). Every auth user
// created here is deleted in afterAll (cascade removes public.users).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let admin: SupabaseClient;
let svc: IdentityService;

/** auth.users ids to clean up (cascade drops public.users); audit rows by these too. */
const createdUserIds = new Set<string>();

function uniqueEmail(tag: string): string {
  return `signup_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
}

function adminClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} not set — check services/api/.env`);
  return v;
}

/** Look up the auth user id for an email so we can track it for teardown. */
async function findUserIdByEmail(email: string): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`
    select id from public.users where email = ${email} limit 1`;
  return rows[0]?.id ?? null;
}

async function track(email: string): Promise<void> {
  const id = await findUserIdByEmail(email);
  if (id) createdUserIds.add(id);
}

beforeAll(() => {
  sql = makeSql();
  admin = adminClient();
  svc = new IdentityService(createDbClient(), adminClient());
});

afterAll(async () => {
  // Remove audit rows for the test actors first, then delete the auth users
  // (cascade removes public.users). Order keeps the live DB clean.
  const ids = [...createdUserIds];
  if (ids.length) {
    await sql`delete from public.audit_log where actor_user_id in ${sql(ids)}`;
  }
  await Promise.all(
    ids.map((id) => admin.auth.admin.deleteUser(id).then(() => undefined, () => undefined)),
  );
  await sql.end();
});

describe('us_mother_signup — POST /v1/identity/signup', () => {
  it('ac1_signup_creates_unverified_account_with_mother_role_and_audit', async () => {
    const email = uniqueEmail('ac1');
    const res = await svc.signup({ email, password: 'sup3rSecret' });
    await track(email);

    expect(res.status).toBe('verification_sent');

    // public.users mirror created by the trigger with role='mother' (AC-1).
    const rows = await sql<{ id: string; email: string; role: string }[]>`
      select id, email, role from public.users where email = ${email}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.role).toBe('mother');

    // Account is UNVERIFIED: auth.users.email_confirmed_at IS NULL (AC-3 invariant).
    const conf = await sql<{ email_confirmed_at: string | null }[]>`
      select email_confirmed_at from auth.users where id = ${rows[0]!.id}`;
    expect(conf[0]!.email_confirmed_at).toBeNull();

    // AUDIT_LOG user.signup written: actor = new user, email + role recorded.
    const audit = await sql<{ action: string; after: Record<string, unknown> | null }[]>`
      select action, after from public.audit_log
      where actor_user_id = ${rows[0]!.id} and action = 'user.signup'`;
    expect(audit.length).toBe(1);
    expect((audit[0]!.after as { email: string }).email).toBe(email);
    expect((audit[0]!.after as { role: string }).role).toBe('mother');
  });

  it('ac6_password_never_in_audit_or_public_users', async () => {
    const email = uniqueEmail('ac6');
    const password = 'PlaintextNeverStored9';
    await svc.signup({ email, password });
    await track(email);

    const id = await findUserIdByEmail(email);
    // The plaintext password appears nowhere in our audit rows for this actor...
    const audit = await sql<{ before: unknown; after: unknown }[]>`
      select before, after from public.audit_log where actor_user_id = ${id}`;
    const blob = JSON.stringify(audit);
    expect(blob).not.toContain(password);
    expect(blob).not.toMatch(/password|token/i);

    // ...nor in the public.users mirror (no password column exists there).
    const userBlob = JSON.stringify(
      await sql`select * from public.users where id = ${id}`,
    );
    expect(userBlob).not.toContain(password);
  });

  it('ac4_duplicate_email_rejected_explicitly_no_second_row', async () => {
    const email = uniqueEmail('ac4');
    const first = await svc.signup({ email, password: 'firstPass12' });
    await track(email);
    expect(first.status).toBe('verification_sent');

    const second = await svc.signup({ email, password: 'secondPass12' });
    expect(second.status).toBe('already_registered'); // explicit, D-2

    // No second row created for the same (normalized) email.
    const rows = await sql<{ id: string }[]>`
      select id from public.users where email = ${email}`;
    expect(rows.length).toBe(1);
  });

  it('edge5_email_case_and_whitespace_normalized', async () => {
    const base = uniqueEmail('edge5'); // lowercase, no spaces
    // Same address with mixed case + surrounding whitespace via the Zod contract.
    const messy = `  ${base.toUpperCase()} `;
    const parsed = SignupRequest.parse({ email: messy, password: 'pass1234' });
    expect(parsed.email).toBe(base); // trim + lowercase (EDGE-5)

    const first = await svc.signup({ email: base, password: 'pass1234' });
    await track(base);
    expect(first.status).toBe('verification_sent');

    // The messy variant is treated as the SAME address — rejected as duplicate.
    const dup = await svc.signup(parsed);
    expect(dup.status).toBe('already_registered');

    const rows = await sql<{ id: string }[]>`
      select id from public.users where email = ${base}`;
    expect(rows.length).toBe(1);
  });

  it('d4_password_min_8_boundary', () => {
    // 7 chars rejected; exactly 8 accepted (D-4 / AC-1).
    expect(SignupRequest.safeParse({ email: 'a@b.co', password: '1234567' }).success).toBe(false);
    expect(SignupRequest.safeParse({ email: 'a@b.co', password: '12345678' }).success).toBe(true);
  });

  it('edge1_concurrent_signup_same_email_one_row', async () => {
    const email = uniqueEmail('edge1');
    // Fire two signups for the same email simultaneously. Exactly one must create
    // the row (DB unique constraint on public.users.email); the loser gets the
    // AC-4 already_registered path. Real parallel calls, no mocks.
    const [a, b] = await Promise.all([
      svc.signup({ email, password: 'racePass123' }),
      svc.signup({ email, password: 'racePass123' }),
    ]);
    await track(email);

    const statuses = [a.status, b.status].sort();
    // One winner (verification_sent), one loser (already_registered).
    expect(statuses).toEqual(['already_registered', 'verification_sent']);

    const rows = await sql<{ id: string }[]>`
      select id from public.users where email = ${email}`;
    expect(rows.length).toBe(1); // exactly one row despite the race (EDGE-1)
  });
});

describe('us_mother_signup — POST /v1/identity/verify/resend', () => {
  it('ac5_resend_returns_verification_sent_for_unverified_account', async () => {
    const email = uniqueEmail('ac5');
    await svc.signup({ email, password: 'resendPass12' });
    await track(email);

    // Resend rotates the Supabase-managed token (prior link invalidated) and
    // returns the neutral verification_sent status (AC-5).
    const res = await svc.resendVerification({ email });
    expect(res.status).toBe('verification_sent');

    // Account stays unverified after a resend (no state change to confirmation).
    const id = await findUserIdByEmail(email);
    const conf = await sql<{ email_confirmed_at: string | null }[]>`
      select email_confirmed_at from auth.users where id = ${id}`;
    expect(conf[0]!.email_confirmed_at).toBeNull();
  });

  it('ac5_resend_is_neutral_for_unknown_email', async () => {
    // Anti-enumeration on the resend path: an unknown email still returns the
    // neutral verification_sent status without creating anything.
    const res = await svc.resendVerification({ email: uniqueEmail('ac5_unknown') });
    expect(res.status).toBe('verification_sent');
  });
});
