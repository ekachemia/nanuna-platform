/**
 * FE binding for mother signup (us_mother_signup) against the merged backend:
 *   POST /v1/identity/signup        -> { status: 'verification_sent' | 'already_registered' }
 *   POST /v1/identity/verify/resend -> { status: 'verification_sent' }
 *
 * Pure, dependency-light helpers so the contract mapping + form validation are
 * unit-testable without a browser (vitest env is node). UI lives in the (auth)
 * route components, which drive these.
 *
 * Email is normalized (trim + lowercase) here too — the backend Zod schema does
 * the authoritative normalization, but matching it on the client keeps EDGE-5
 * ("M@Example.com " === m@example.com) consistent and avoids a needless 4xx.
 */

/** Min password length — mirrors the backend Zod contract (D-4 / AC-1). */
export const PASSWORD_MIN = 8;

/** Same shape the signup form holds. */
export interface SignupFormValues {
  email: string;
  password: string;
  confirm: string;
}

/** i18n message keys for each field error (resolved to copy by the form). */
export interface SignupFieldErrors {
  email?: "signup.error.emailRequired" | "signup.error.emailInvalid";
  password?: "signup.error.passwordTooShort";
  confirm?: "signup.error.confirmMismatch";
}

/** Basic email shape — intentionally permissive; the backend is authoritative. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normalize an email the way the backend Zod schema does (trim + lowercase). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Validate the signup form. Returns an empty object when valid; otherwise a map
 * of field -> i18n error key. Confirm-match is an FE-only concern (the backend
 * never sees `confirm`).
 */
export function validateSignup(values: SignupFormValues): SignupFieldErrors {
  const errors: SignupFieldErrors = {};
  const email = normalizeEmail(values.email);

  if (email.length === 0) {
    errors.email = "signup.error.emailRequired";
  } else if (!EMAIL_RE.test(email)) {
    errors.email = "signup.error.emailInvalid";
  }

  if (values.password.length < PASSWORD_MIN) {
    errors.password = "signup.error.passwordTooShort";
  }

  if (values.confirm !== values.password) {
    errors.confirm = "signup.error.confirmMismatch";
  }

  return errors;
}

/** Outcome the signup form renders against. `error` is a transport/server fault. */
export type SignupOutcome =
  | { status: "verification_sent" }
  | { status: "already_registered" }
  | { status: "error" };

export type ResendOutcome =
  | { status: "verification_sent" }
  | { status: "error" };

/** Injectable deps so the network mapping is unit-testable. */
export interface IdentityClientDeps {
  fetch: typeof fetch;
  /** API base, e.g. NEXT_PUBLIC_API_URL. */
  apiBase: string;
}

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

/** Submit signup; maps the backend response (or any fault) to a SignupOutcome. */
export async function submitSignup(
  input: { email: string; password: string },
  deps: IdentityClientDeps,
): Promise<SignupOutcome> {
  try {
    const res = await postJson(deps, "/v1/identity/signup", {
      email: normalizeEmail(input.email),
      password: input.password,
    });
    if (!res.ok) return { status: "error" };
    const body = (await res.json()) as { status?: unknown };
    if (body.status === "verification_sent") return { status: "verification_sent" };
    if (body.status === "already_registered") return { status: "already_registered" };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Resend the verification email for an unverified account (AC-5). */
export async function resendVerification(
  email: string,
  deps: IdentityClientDeps,
): Promise<ResendOutcome> {
  try {
    const res = await postJson(deps, "/v1/identity/verify/resend", {
      email: normalizeEmail(email),
    });
    if (!res.ok) return { status: "error" };
    const body = (await res.json()) as { status?: unknown };
    if (body.status === "verification_sent") return { status: "verification_sent" };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Resolve the API base from the public env (browser-safe). */
export function apiBase(): string {
  return process.env.NEXT_PUBLIC_API_URL ?? "";
}
