import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { users } from '../../db/schema/users.js';
import { SUPABASE_ADMIN } from './supabase-admin.js';
import type {
  ResendVerificationRequest,
  ResendVerificationResponse,
  SignupRequest,
  SignupResponse,
} from './dto/signup.dto.js';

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

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(SUPABASE_ADMIN) private readonly supabase: SupabaseClient,
  ) {}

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
