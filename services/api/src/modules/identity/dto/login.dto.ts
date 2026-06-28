import { z } from 'zod';

/**
 * Typed contract for us_mother_login (see stories/us_mother_login/tech.md
 * §Typed Contract Slot). Email is normalized (trim + lowercase) so login,
 * lockout counting, and reset matching treat `M@Example.com ` and
 * `m@example.com` as the same user (EDGE-4).
 */

// POST /v1/identity/login -----------------------------------------------------
export const LoginRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
  // Length policy lives at signup/reset; login only compares against the stored hash.
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export type AppRole = 'mother' | 'reception_admin' | 'nanuna' | 'admin';

export interface AuthSession {
  /** Supabase JWT: carries app_metadata.role + sub (= mother_id, §3) */
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: { id: string; email: string; role: AppRole };
}

/**
 * Discriminated login result. The failure shapes for wrong-password and
 * unknown-email are deliberately indistinguishable (`invalid_credentials`) so the
 * endpoint is not an account-enumeration oracle (AC-3).
 */
export type LoginResult =
  | { status: 'authenticated'; session: AuthSession } // AC-1
  | { status: 'invalid_credentials' } // AC-3 (also unknown email)
  | { status: 'email_unverified'; canResend: true } // AC-2
  | { status: 'locked'; retryAfterSeconds: number }; // AC-4 / EDGE-3

// POST /v1/identity/forgot-password — ALWAYS neutral (EDGE-1) -----------------
export const ForgotPasswordRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

/** Identical for any email, existing or not (anti-enumeration, EDGE-1). */
export interface ForgotPasswordResponse {
  status: 'reset_email_sent';
}

// POST /v1/identity/reset-password (driven by the emailed recovery link) -------
// The emailed recovery link carries a single-use Supabase `token_hash`. The
// server exchanges it for a short-lived recovery session (auth.verifyOtp recovery)
// and then sets the new password on that session and clears the lockout. Doing
// the verifyOtp server-side keeps the recovery grant off the browser and lets us
// audit the completion atomically.
export const ResetPasswordRequest = z.object({
  /** Single-use recovery token_hash from the emailed link (Supabase recovery). */
  tokenHash: z.string().min(1),
  /** New password — min 8 (inherited us_mother_signup D-4). */
  password: z.string().min(8),
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

export type ResetResult =
  | { status: 'password_updated' } // AC-6
  | { status: 'expired_or_used' } // EDGE-2
  | { status: 'invalid' };
