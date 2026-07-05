import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { eq, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { users } from '../../db/schema/users.js';
import { loginAttempts } from '../../db/schema/login-attempts.js';
import { SUPABASE_ADMIN } from './supabase-admin.js';
import type {
  ResendVerificationRequest,
  ResendVerificationResponse,
  SignupRequest,
  SignupResponse,
} from './dto/signup.dto.js';
import type {
  AppRole,
  ForgotPasswordRequest,
  ForgotPasswordResponse,
  LoginRequest,
  LoginResult,
  ResetPasswordRequest,
  ResetResult,
} from './dto/login.dto.js';

/** us_mother_login D-2: 5 consecutive failures lock the account... */
const LOCK_THRESHOLD = 5;
/** ...for 15 minutes, then auto-unlock with no operator action (AC-4). */
const LOCK_WINDOW_SECONDS = 15 * 60;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set — see services/api/.env.example`);
  return v;
}

/**
 * identity — mother signup + verification resend (us_mother_signup).
 *
 * Auth is Supabase Auth (GoTrue): Supabase owns the password hash, the
 * verification token (single-use, 24h TTL), and the session (D-1). The
 * handle_new_user() trigger mints the public.users mirror with role='mother'
 * atomically on auth.users insert — role is NEVER set from client input.
 *
 * Verification completion (verifyOtp) and login-block-until-verified are
 * Supabase-managed / owned by us_mother_login (D-3) — not endpoints of this story.
 */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);

  /**
   * Factory for a fresh public anon (publishable-key) client — used for the
   * user-credential flows (signInWithPassword / resetPasswordForEmail) and the
   * recovery flow (verifyOtp + updateUser on the SAME client) that must NOT run
   * on the service-role key. Injectable so logic-level tests pass a deterministic
   * in-memory fake (no network → no GoTrue 429 flakiness); defaults to the real
   * Supabase client in production.
   */
  private readonly anonFactory: () => SupabaseClient;

  /** A long-lived anon client for stateless calls (signIn / resetPasswordForEmail). */
  private readonly anon: SupabaseClient;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(SUPABASE_ADMIN) private readonly supabase: SupabaseClient,
    @Optional() anonFactory?: () => SupabaseClient,
  ) {
    this.anonFactory =
      anonFactory ??
      (() =>
        createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_PUBLISHABLE_KEY'), {
          auth: { autoRefreshToken: false, persistSession: false },
        }));
    this.anon = this.anonFactory();
  }

  /**
   * AC-1/AC-4/AC-6/EDGE-1/EDGE-5. `email` arrives already normalized
   * (trim + lowercase) from the Zod contract. The password is used only to
   * create the Supabase-hashed credential — it is never persisted by us, never
   * logged, and never written to AUDIT_LOG.
   */
  async signup(input: SignupRequest): Promise<SignupResponse> {
    const { email, password } = input;

    // AC-4 / D-2: explicit duplicate-email check against the public.users mirror.
    // citext makes this case-insensitive; the email is already normalized (EDGE-5).
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      // No second row, no new token, no email via this path (AC-4).
      return { status: 'already_registered' };
    }

    // Create the UNCONFIRMED auth.users row via the admin API. The trigger then
    // mints public.users { id, email, role: 'mother' }. email_confirm:false keeps
    // the account unverified until the link is opened (AC-3 invariant).
    const { data, error } = await this.supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: false,
      // Role MUST be set into app_metadata server-side: authz (the JwtVerifier and
      // RLS public.app_role()) reads the app role from the signed JWT
      // app_metadata.role claim, NOT from public.users. The handle_new_user()
      // trigger (0005) mirrors this into public.users. Without it a mother's JWT
      // carries no role and every authenticated call 401s. Mirrors the staff path
      // (inviteUserByEmail { app_metadata: { role } }).
      app_metadata: { role: 'mother' },
    });

    if (error || !data?.user) {
      // EDGE-1: a concurrent signup that won the unique race surfaces here as a
      // duplicate from Supabase; map to the explicit AC-4 path (no leak of which
      // request lost). Any other error propagates.
      if (this.isDuplicateError(error?.message)) {
        return { status: 'already_registered' };
      }
      throw new Error(`signup failed: ${error?.message ?? 'no user returned'}`);
    }

    const userId = data.user.id;

    // Generate the Supabase-managed verification link (single-use, 24h TTL).
    // In prod the email is physically delivered via Resend SMTP (D-3); generating
    // the link is what arms verification. We do not log the link/token.
    const { error: linkError } = await this.supabase.auth.admin.generateLink({
      type: 'signup',
      email,
      password,
    });
    if (linkError) {
      // Account exists but the link could not be generated — surface so the caller
      // can retry resend. Token/link never logged.
      this.logger.error(`generateLink(signup) failed for new user: ${linkError.message}`);
    }

    // §M+2 audit: redacted user.signup security event. actor = the new user.
    // before:null (creation); after carries the email + role only — NEVER the
    // password or any token (AC-6 / redaction).
    await this.writeAudit({
      actorUserId: userId,
      action: 'user.signup',
      entityId: userId,
      after: { email, role: 'mother' },
    });

    return { status: 'verification_sent' };
  }

  /**
   * AC-5. Re-arms verification for an unverified account: generateLink rotates
   * the Supabase token (prior unused link invalidated) and the new email is sent
   * via Resend SMTP. Neutral by contract — does not reveal whether the email
   * exists or is already verified (anti-enumeration on this path).
   */
  async resendVerification(
    input: ResendVerificationRequest,
  ): Promise<ResendVerificationResponse> {
    // resend({ type: 'signup' }) rotates the existing signup token for an
    // unconfirmed account (prior link invalidated) and re-sends via Resend SMTP —
    // it operates on the existing user, so no password is needed.
    const { error } = await this.supabase.auth.resend({
      type: 'signup',
      email: input.email,
    });
    if (error) {
      // Stay neutral to the caller; log server-side only (no token in the message).
      this.logger.warn(`resend verification: ${error.message}`);
    }
    return { status: 'verification_sent' };
  }

  /**
   * AC-1/AC-2/AC-3/AC-4/EDGE-3/EDGE-4. Login: normalize email (done by Zod),
   * then in ONE transaction keyed on the user's login_attempts row:
   *   1. lock the counter row (SELECT ... FOR UPDATE) so concurrent failures
   *      serialize and the lock engages at EXACTLY 5 (EDGE-5);
   *   2. if currently locked (locked_until > now()) refuse as `locked` BEFORE any
   *      password check — a correct password during the window is still refused and
   *      the lock is not extended (EDGE-3);
   *   3. if the account is unverified (auth.users.email_confirmed_at IS NULL),
   *      refuse with `email_unverified` and issue NO session (AC-2);
   *   4. call Supabase signInWithPassword: on success reset the counter + audit
   *      `user.login_succeeded` + return the JWT session (AC-1); on failure
   *      increment the counter, lock + audit `user.login_locked` once at 5,
   *      always audit `user.login_failed`, return generic `invalid_credentials`.
   *
   * The plaintext password is only ever passed to Supabase for comparison; it is
   * never persisted by us, never logged, never written to AUDIT_LOG (D-4 / §M+2).
   */
  async login(input: LoginRequest): Promise<LoginResult> {
    const { email, password } = input;

    // Look up the app-mirror user (citext == normalized match, EDGE-4). Unknown
    // email returns the SAME generic result as a wrong password (anti-enumeration,
    // AC-3) — no row to lock, no audit actor.
    const userRows = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (userRows.length === 0) {
      // Still verify a credential to keep the timing comparable (RISK-2) and never
      // reveal which factor failed.
      await this.anon.auth.signInWithPassword({ email, password });
      return { status: 'invalid_credentials' };
    }
    const userId = userRows[0]!.id;

    // Ensure the counter row exists (idempotent) so the atomic increment below
    // always targets a row.
    await this.db
      .insert(loginAttempts)
      .values({ userId, failedCount: 0 })
      .onConflictDoNothing({ target: loginAttempts.userId });

    // EDGE-3 / AC-4: lockout pre-check under a row lock, BEFORE any password
    // check. A correct password during an active window is still refused and the
    // lock is NOT extended (we read locked_until and return without writing).
    const lockCheck = await this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ lockedUntil: loginAttempts.lockedUntil })
        .from(loginAttempts)
        .where(eq(loginAttempts.userId, userId))
        .for('update');
      const lockedUntil = rows[0]?.lockedUntil ?? null;
      const now = Date.now();
      if (lockedUntil && lockedUntil.getTime() > now) {
        return { locked: true as const, retryAfterSeconds: Math.ceil((lockedUntil.getTime() - now) / 1000) };
      }
      return { locked: false as const };
    });
    if (lockCheck.locked) {
      // No audit on attempts DURING an active window — login_locked is written
      // only on the transition INTO lock (the `failed` branch below).
      return { status: 'locked', retryAfterSeconds: lockCheck.retryAfterSeconds };
    }

    // AC-2: block-until-verified BEFORE any session is issued. No counter change.
    if (!(await this.isEmailConfirmed(userId))) {
      return { status: 'email_unverified', canResend: true };
    }

    // Verify the credential against Supabase OUTSIDE any row lock so the auth
    // network round-trip never holds a lock (NFR-1) and concurrent failures still
    // serialize on the atomic increment below (EDGE-5). The password leaves this
    // process only to Supabase; it is never written anywhere by us.
    const { data, error } = await this.anon.auth.signInWithPassword({ email, password });

    let decision:
      | { kind: 'authenticated'; session: { accessToken: string; refreshToken: string; expiresAt: number; role: AppRole } }
      | { kind: 'failed'; locked: boolean };

    if (error || !data.session) {
      // AC-3 / AC-4 / EDGE-5: atomic single-statement increment. The CASE engages
      // the lock at EXACTLY the threshold and ONLY while not already locked, so N
      // concurrent failures land the count at N with the lock set once. We detect
      // the single into-lock TRANSITION (caused_lock) so user.login_locked is
      // audited exactly once, regardless of how many requests overshoot.
      // Atomic increment as an UPSERT so it is immune to the insert/visibility
      // gap that a bare UPDATE has under concurrency: if two requests race on a
      // brand-new counter, a plain UPDATE could match 0 rows (the other request's
      // INSERT not yet visible) and silently LOSE an increment. ON CONFLICT DO
      // UPDATE always affects exactly one row and takes the row lock, so N
      // concurrent failures land the count at exactly N (EDGE-5).
      //
      // SET references the EXISTING (pre-conflict) row via the table-qualified
      // login_attempts.* ; RETURNING is the POST-update value. The CASE engages
      // the lock the moment the existing count + 1 reaches the threshold, and
      // caused_lock = (new count == threshold) is the single into-lock
      // transition, fired exactly once.
      const updated = await this.db.execute(sql`
        INSERT INTO public.login_attempts (user_id, failed_count, last_failed_at, locked_until, updated_at)
        VALUES (${userId}, 1, now(), NULL, now())
        ON CONFLICT (user_id) DO UPDATE
           SET failed_count = login_attempts.failed_count + 1,
               last_failed_at = now(),
               locked_until = CASE
                 WHEN login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until > now()
                   THEN login_attempts.locked_until
                 WHEN login_attempts.failed_count + 1 >= ${LOCK_THRESHOLD}
                   THEN now() + (${LOCK_WINDOW_SECONDS} * interval '1 second')
                 ELSE NULL
               END,
               updated_at = now()
        RETURNING failed_count AS new_count,
                  (failed_count = ${LOCK_THRESHOLD}) AS caused_lock
      `);
      const row = (updated as unknown as Array<{ new_count: number; caused_lock: boolean }>)[0]!;
      decision = { kind: 'failed', locked: row.caused_lock };
    } else {
      // AC-1: success. Reset the counter + clear any lock.
      await this.db
        .update(loginAttempts)
        .set({ failedCount: 0, lockedUntil: null, updatedAt: new Date() })
        .where(eq(loginAttempts.userId, userId));
      decision = {
        kind: 'authenticated',
        session: {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: data.session.expires_at ?? 0,
          role: (data.user?.app_metadata?.role as AppRole | undefined) ?? 'mother',
        },
      };
    }

    // Audit + result mapping happen outside the lock window to keep it short
    // (NFR-1). Each branch writes its §M+2 security event with the password
    // already redacted (we never put it in the audit payload).
    // Audit + result mapping happen outside the lock/auth path (NFR-1). Each
    // branch writes its §M+2 security event with the password already redacted.
    switch (decision.kind) {
      case 'failed':
        await this.writeAudit({
          actorUserId: userId,
          action: 'user.login_failed',
          entityId: userId,
          after: { result: 'invalid_credentials' },
        });
        if (decision.locked) {
          await this.writeAudit({
            actorUserId: userId,
            action: 'user.login_locked',
            entityId: userId,
            after: { lockedForSeconds: LOCK_WINDOW_SECONDS, threshold: LOCK_THRESHOLD },
          });
          return { status: 'locked', retryAfterSeconds: LOCK_WINDOW_SECONDS };
        }
        return { status: 'invalid_credentials' };
      case 'authenticated':
        await this.writeAudit({
          actorUserId: userId,
          action: 'user.login_succeeded',
          entityId: userId,
          after: { result: 'authenticated' },
        });
        return {
          status: 'authenticated',
          session: {
            accessToken: decision.session.accessToken,
            refreshToken: decision.session.refreshToken,
            expiresAt: decision.session.expiresAt,
            user: { id: userId, email, role: decision.session.role },
          },
        };
    }
  }

  /**
   * AC-5 / EDGE-1. Always returns the neutral `reset_email_sent` whether or not
   * the email exists (anti-enumeration). For an existing user, Supabase issues a
   * single-use recovery token (24h TTL, prior unused invalidated) and sends the
   * email via Resend SMTP; we write `user.password_reset_requested` only when a
   * matching user exists (actor = that user). No token is ever logged.
   */
  async forgotPassword(input: ForgotPasswordRequest): Promise<ForgotPasswordResponse> {
    const { email } = input;
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      const { error } = await this.anon.auth.resetPasswordForEmail(email);
      if (error) {
        // Stay neutral to the caller; log server-side only (never the token).
        this.logger.warn(`resetPasswordForEmail failed: ${error.message}`);
      }
      await this.writeAudit({
        actorUserId: existing[0]!.id,
        action: 'user.password_reset_requested',
        entityId: existing[0]!.id,
        after: { channel: 'email' },
      });
    }
    // EDGE-1: identical response regardless of account existence; no token/email
    // for a non-existent address.
    return { status: 'reset_email_sent' };
  }

  /**
   * AC-6 / EDGE-2. Driven by the emailed recovery link's single-use token_hash.
   * The server exchanges it for a recovery session (auth.verifyOtp recovery),
   * sets the new password on that session (auth.updateUser), clears the lockout
   * so the mother can log in immediately, and audits `user.password_reset_completed`.
   * An invalid/expired/used recovery token changes NO password (EDGE-2). The new
   * plaintext password is only passed to Supabase; never persisted/logged/audited.
   */
  async resetPassword(input: ResetPasswordRequest): Promise<ResetResult> {
    const { tokenHash, password } = input;

    // A throwaway anon client. verifyOtp(recovery) consumes the single-use
    // token_hash and SETS the recovery session on THIS client instance; the
    // subsequent updateUser({password}) then runs under that recovery grant on
    // the same client. (Calling updateUser via a bare bearer header does not bind
    // the session, which is why the password change previously failed.)
    const recovery = this.anonFactory();

    const { data: verified, error: verifyErr } = await recovery.auth.verifyOtp({
      type: 'recovery',
      token_hash: tokenHash,
    });
    if (verifyErr || !verified.session || !verified.user) {
      // EDGE-2: expired / already-used / invalid recovery token — no password change.
      return { status: 'expired_or_used' };
    }
    const userId = verified.user.id;

    const { error: updErr } = await recovery.auth.updateUser({ password });
    if (updErr) {
      return { status: 'invalid' };
    }

    // AC-6: clear any active lockout so she can log in immediately.
    await this.db
      .insert(loginAttempts)
      .values({ userId, failedCount: 0, lockedUntil: null })
      .onConflictDoUpdate({
        target: loginAttempts.userId,
        set: { failedCount: 0, lockedUntil: null, updatedAt: new Date() },
      });

    await this.writeAudit({
      actorUserId: userId,
      action: 'user.password_reset_completed',
      entityId: userId,
      after: { result: 'password_updated' },
    });
    return { status: 'password_updated' };
  }

  /**
   * Read auth.users.email_confirmed_at via the service-role admin API for the
   * block-until-verified gate (AC-2). Read separately (not joined) — auth is a
   * Supabase-managed schema; we never cross-schema JOIN it.
   */
  private async isEmailConfirmed(userId: string): Promise<boolean> {
    const { data, error } = await this.supabase.auth.admin.getUserById(userId);
    if (error || !data.user) return false;
    return Boolean(data.user.email_confirmed_at);
  }

  /** True when Supabase reports the email already exists (lost the unique race). */
  private isDuplicateError(message?: string): boolean {
    if (!message) return false;
    return /already (been )?registered|already exists|duplicate/i.test(message);
  }

  /** Insert a redacted audit row (service-role client; audit_log is service-role only). */
  private async writeAudit(row: {
    actorUserId: string | null;
    action: string;
    entityId: string | null;
    after: Record<string, unknown> | null;
  }): Promise<void> {
    try {
      await this.db.insert(auditLog).values({
        actorUserId: row.actorUserId,
        action: row.action,
        entity: 'users',
        entityId: row.entityId,
        before: null,
        after: row.after,
      });
    } catch (e) {
      // Auditing must not crash the response path; surface for ops.
      this.logger.error(`failed to write ${row.action} audit: ${(e as Error).message}`);
    }
  }
}
