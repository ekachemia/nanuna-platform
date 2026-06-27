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
