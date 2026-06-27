/**
 * @nanuna/types — shared types across backend, frontend, and future native mobile.
 *
 * Keep this package dependency-free (pure types/enums). Domain rules live in
 * context/business_logic.md; this is only the typed contract surface.
 */

// ---------------------------------------------------------------------------
// Identity / roles (§3 role & multi-tenancy spine)
// ---------------------------------------------------------------------------

/**
 * Canonical roles. `role` is set server-side only (never from client input).
 * - mother: self-signup default
 * - reception_admin: front-desk staff
 * - nanuna: childcare staff
 * - admin: platform administrator (carried forward from us_staff_accounts / us_role_access_control)
 *
 * Mirrors the Postgres `user_role` enum (see supabase/migrations/0001_init_identity.sql).
 */
export type UserRole = 'mother' | 'reception_admin' | 'nanuna' | 'admin';

/**
 * Canonical app user read model (drives §3 authz).
 * `id` === `auth.users.id`; `emailVerifiedAt` mirrors `auth.users.email_confirmed_at`
 * (it is not stored on public.users). See stories/us_mother_signup/tech.md.
 */
export interface AppUser {
  /** uuid === auth.users.id */
  id: string;
  /** normalized (trim + lowercase), unique */
  email: string;
  role: UserRole;
  /** ISO timestamp, or null while unconfirmed */
  emailVerifiedAt: string | null;
  /** ISO timestamp */
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Billing / visits (§ billing — the visit spine)
// ---------------------------------------------------------------------------

/** Lifecycle of a visit (the single open container a mother's charges accrue to). */
export type VisitStatus = 'open' | 'closed' | 'settled';

// ---------------------------------------------------------------------------
// Payments (§ payments — settlement)
// ---------------------------------------------------------------------------

/** How a settled visit was paid. */
export type PaymentMethod = 'desk' | 'wallet';

// ---------------------------------------------------------------------------
// Authz error contract (§3 authz spine — us_role_access_control)
// ---------------------------------------------------------------------------

/**
 * Uniform authz failure shapes the API returns (see
 * services/api/src/modules/identity/auth/authz.exception.ts). The FE binds to
 * these to drive recovery UI — never to any leaked tenant data:
 *  - 401 -> { status: 'session_expired' } -> /login?expired=1   (EDGE-4)
 *  - 403 -> { status: 'forbidden' }        -> /403              (AC-6 / EDGE-1)
 *
 * A foreign row and a missing row both surface as `forbidden`, so the FE has no
 * enumeration oracle either (EDGE-1): it must render identical, neutral copy.
 */
export type AuthzStatus = 'session_expired' | 'forbidden';

export interface AuthzError {
  status: AuthzStatus;
}

/**
 * Narrow an unknown response body to an AuthzError. Returns null when the body
 * is not one of the uniform authz shapes (so callers never branch on partial /
 * spoofed payloads).
 */
export function parseAuthzError(body: unknown): AuthzError | null {
  if (typeof body !== 'object' || body === null) return null;
  const status = (body as { status?: unknown }).status;
  if (status === 'session_expired' || status === 'forbidden') {
    return { status };
  }
  return null;
}
