/**
 * Verification-link landing logic (us_mother_signup, AC-2 / EDGE-2/3/4).
 *
 * The emailed verification link carries a Supabase `token_hash`. Completion is
 * client-side per tech.md D-3: call `auth.verifyOtp({ type: 'signup', token_hash })`.
 * Supabase owns single-use + 24h TTL semantics; this module maps the outcome to
 * a neutral user-facing result so the landing page can render success / expired /
 * invalid / already-verified states (with a resend affordance on the failures).
 *
 * The Supabase client is injected (the `auth.verifyOtp` surface only) so the
 * mapping is unit-testable without a real token or browser.
 */

export type VerifyStatus = "verified" | "expired" | "invalid" | "already_verified";

export interface VerifyResult {
  status: VerifyStatus;
}

/** Minimal slice of the Supabase client this module needs. */
export interface VerifyOtpClient {
  auth: {
    verifyOtp(params: {
      type: "signup";
      token_hash: string;
    }): Promise<{ error: { message: string } | null }>;
  };
}

/**
 * Classify a Supabase verifyOtp error message into a user-facing status.
 * EDGE-3 (reused/used link on an already-confirmed account) is neutral, not an
 * error; EDGE-2 is a TTL expiry; everything else is the generic invalid state
 * (EDGE-4 — never reveals whether an account exists).
 */
export function mapVerifyError(message: string): VerifyStatus {
  const m = message.toLowerCase();
  if (m.includes("already confirmed") || m.includes("already verified")) {
    return "already_verified";
  }
  if (m.includes("expired") || m.includes("otp_expired")) {
    return "expired";
  }
  return "invalid";
}

/**
 * Run the verification against Supabase and map the outcome. A missing/empty
 * token short-circuits to `invalid` without calling Supabase (EDGE-4 — tampered
 * or absent link).
 */
export async function runVerifyOtp(
  client: VerifyOtpClient,
  tokenHash: string | null | undefined,
): Promise<VerifyResult> {
  const token = (tokenHash ?? "").trim();
  if (token.length === 0) return { status: "invalid" };

  const { error } = await client.auth.verifyOtp({
    type: "signup",
    token_hash: token,
  });

  if (!error) return { status: "verified" };
  return { status: mapVerifyError(error.message) };
}
