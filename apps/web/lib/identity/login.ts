/**
 * FE binding for mother login + password reset (us_mother_login) against the
 * merged backend identity surface:
 *   POST /v1/identity/login           -> LoginResult (discriminated)
 *   POST /v1/identity/forgot-password -> { status: 'reset_email_sent' }   (always neutral)
 *   POST /v1/identity/reset-password  -> ResetResult (discriminated)
 *
 * Pure, dependency-light helpers so the contract mapping + form validation are
 * unit-testable without a browser (vitest env is node). UI lives in the (auth)
 * route components, which drive these.
 *
 * The result shapes mirror the backend DTOs verbatim
 * (services/api/src/modules/identity/dto/login.dto.ts) so the FE never invents a
 * status the server can't emit. Anti-enumeration (AC-3 / EDGE-1) is preserved by
 * NOT branching on whether an email exists — the server returns the same generic
 * `invalid_credentials` / neutral `reset_email_sent` either way; the FE simply
 * renders what it is given.
 *
 * Email is normalized (trim + lowercase) here too — the backend Zod schema does
 * the authoritative normalization, but matching it on the client keeps EDGE-4
 * ("M@Example.com " === m@example.com) consistent and avoids a needless 4xx.
 */

import {
  apiBase,
  normalizeEmail,
  PASSWORD_MIN,
  type IdentityClientDeps,
} from "./signup";

export { apiBase, normalizeEmail, PASSWORD_MIN, type IdentityClientDeps };

/** Min email shape — permissive; the backend Zod schema is authoritative. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function postJson(deps: IdentityClientDeps, path: string, body: unknown): Promise<Response> {
  // Call unbound: browsers throw "Illegal invocation" if window.fetch runs with a
  // non-window `this` (it would here, since fetch lives on the deps object).
  const doFetch = deps.fetch;
  return doFetch(`${deps.apiBase}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

// --- Login -------------------------------------------------------------------

/** Mirrors the backend AuthSession (login.dto.ts). */
export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: { id: string; email: string; role: string };
}

/**
 * Discriminated login outcome the form renders against. The four backend
 * statuses are passed through verbatim; `error` is an added FE-only transport
 * fault (network/5xx) — distinct from the server's deliberately-generic
 * `invalid_credentials` so a transient outage is not shown as bad credentials.
 */
export type LoginOutcome =
  | { status: "authenticated"; session: AuthSession } // AC-1
  | { status: "invalid_credentials" } // AC-3 (also unknown email — indistinguishable)
  | { status: "email_unverified"; canResend: true } // AC-2
  | { status: "locked"; retryAfterSeconds: number } // AC-4 / EDGE-3
  | { status: "error" };

/** i18n keys for client-side login field validation (empty fields only). */
export interface LoginFieldErrors {
  email?: "login.error.emailRequired" | "login.error.emailInvalid";
  password?: "login.error.passwordRequired";
}

/** Validate the login form client-side. Empty object ⇒ ok to submit. */
export function validateLogin(values: { email: string; password: string }): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const email = normalizeEmail(values.email);
  if (email.length === 0) errors.email = "login.error.emailRequired";
  else if (!EMAIL_RE.test(email)) errors.email = "login.error.emailInvalid";
  if (values.password.length === 0) errors.password = "login.error.passwordRequired";
  return errors;
}

/** Submit login; maps the backend LoginResult (or any fault) to a LoginOutcome. */
export async function submitLogin(
  input: { email: string; password: string },
  deps: IdentityClientDeps,
): Promise<LoginOutcome> {
  try {
    const res = await postJson(deps, "/v1/identity/login", {
      email: normalizeEmail(input.email),
      password: input.password,
    });
    // The endpoint is 200 for every business outcome (anti-enumeration); a non-2xx
    // is a transport/server fault, not a credentials result.
    if (!res.ok) return { status: "error" };
    const body = (await res.json()) as { status?: unknown } & Record<string, unknown>;
    switch (body.status) {
      case "authenticated":
        return { status: "authenticated", session: body.session as AuthSession };
      case "invalid_credentials":
        return { status: "invalid_credentials" };
      case "email_unverified":
        return { status: "email_unverified", canResend: true };
      case "locked":
        return {
          status: "locked",
          retryAfterSeconds:
            typeof body.retryAfterSeconds === "number" ? body.retryAfterSeconds : 0,
        };
      default:
        return { status: "error" };
    }
  } catch {
    return { status: "error" };
  }
}

// --- Forgot password ---------------------------------------------------------

/**
 * Forgot-password outcome. The success status is ALWAYS `reset_email_sent`
 * regardless of whether the account exists (EDGE-1 anti-enumeration); `error` is
 * an FE-only transport fault.
 */
export type ForgotOutcome = { status: "reset_email_sent" } | { status: "error" };

/** Request a reset link; always neutral on success (EDGE-1). */
export async function requestPasswordReset(
  email: string,
  deps: IdentityClientDeps,
): Promise<ForgotOutcome> {
  try {
    const res = await postJson(deps, "/v1/identity/forgot-password", {
      email: normalizeEmail(email),
    });
    if (!res.ok) return { status: "error" };
    const body = (await res.json()) as { status?: unknown };
    if (body.status === "reset_email_sent") return { status: "reset_email_sent" };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Reset password ----------------------------------------------------------

/**
 * Reset outcome. `password_updated` (AC-6) and `expired_or_used` / `invalid`
 * (EDGE-2) are the backend statuses; `error` is an FE-only transport fault.
 * The reset link's single-use Supabase recovery `token_hash` is exchanged
 * SERVER-SIDE (the backend runs auth.verifyOtp recovery), so the FE only forwards
 * the token_hash + new password — it never holds a recovery session in the browser.
 */
export type ResetOutcome =
  | { status: "password_updated" } // AC-6
  | { status: "expired_or_used" } // EDGE-2
  | { status: "invalid" }
  | { status: "error" };

/** i18n keys for client-side reset-form validation (length + match). */
export interface ResetFieldErrors {
  password?: "reset.error.passwordTooShort";
  confirm?: "reset.error.confirmMismatch";
}

/** Validate the set-new-password form client-side (min 8 + confirm match). */
export function validateReset(values: { password: string; confirm: string }): ResetFieldErrors {
  const errors: ResetFieldErrors = {};
  if (values.password.length < PASSWORD_MIN) errors.password = "reset.error.passwordTooShort";
  if (values.confirm !== values.password) errors.confirm = "reset.error.confirmMismatch";
  return errors;
}

/**
 * Submit a new password against the emailed recovery token_hash (AC-6 / EDGE-2).
 * An absent/empty token short-circuits to `invalid` without a network call
 * (tampered or missing link). The backend field name is `password` (not
 * `newPassword`) per the merged DTO; `tokenHash` carries the single-use recovery
 * token from the link.
 */
export async function submitReset(
  input: { tokenHash: string | null | undefined; password: string },
  deps: IdentityClientDeps,
): Promise<ResetOutcome> {
  const tokenHash = (input.tokenHash ?? "").trim();
  if (tokenHash.length === 0) return { status: "invalid" };
  try {
    const res = await postJson(deps, "/v1/identity/reset-password", {
      tokenHash,
      password: input.password,
    });
    if (!res.ok) return { status: "error" };
    const body = (await res.json()) as { status?: unknown };
    if (body.status === "password_updated") return { status: "password_updated" };
    if (body.status === "expired_or_used") return { status: "expired_or_used" };
    if (body.status === "invalid") return { status: "invalid" };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}
