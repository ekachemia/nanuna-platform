/**
 * FE binding for staff account provisioning (us_staff_accounts) against the merged
 * backend identity staff surface:
 *   GET   /v1/identity/staff                 -> ListStaffResponse        (AdminGuard)
 *   POST  /v1/identity/staff                 -> CreateStaffResult        (AdminGuard)
 *   PATCH /v1/identity/staff/:id/role        -> ChangeRoleResult         (AdminGuard)
 *   POST  /v1/identity/staff/set-password    -> SetStaffPasswordResult   (invite token, NOT gated)
 *
 * Pure, dependency-light helpers so the contract mapping + form validation are
 * unit-testable without a browser (vitest env is node). UI lives in the
 * /console/staff and /staff/accept route components, which drive these.
 *
 * The result shapes mirror the backend DTOs verbatim
 * (services/api/src/modules/identity/dto/staff.dto.ts) so the FE never invents a
 * status the server can't emit. The admin-only reads/writes route through
 * authzFetch so a non-admin (AC-3) is redirected to /403 rather than ever
 * rendering staff data — the backend AdminGuard + RLS remain the real enforcement.
 *
 * Email is normalized (trim + lowercase) client-side to match the backend Zod
 * schema (EDGE-1, case-insensitive uniqueness) and avoid a needless 4xx.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, normalizeEmail, PASSWORD_MIN, type IdentityClientDeps } from "./signup";

export { apiBase, normalizeEmail, PASSWORD_MIN, type IdentityClientDeps };

/** Min email shape — permissive; the backend Zod schema is authoritative. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Roles an admin may mint / assign via this flow — `mother`/`admin` excluded (EDGE-2). */
export const OPERATOR_ROLES = ["reception_admin", "nanuna"] as const;
export type OperatorRole = (typeof OPERATOR_ROLES)[number];

/** All app roles (mirrors backend AppRole) — used only to display an existing row's role. */
export type AppRole = "mother" | "reception_admin" | "nanuna" | "admin";

/** Mirrors backend StaffUser (staff.dto.ts). */
export interface StaffUser {
  id: string;
  email: string;
  role: OperatorRole | "admin";
  status: "invite_pending" | "active";
  createdAt: string;
}

// --- List --------------------------------------------------------------------

/**
 * List outcome. `ok` carries the staff array; `error` is an FE-only transport
 * fault. A 401/403 never reaches here — authzFetch redirects (and throws
 * AuthzRedirect) before this resolves, so a denial is never painted (AC-3).
 */
export type ListStaffOutcome = { status: "ok"; staff: StaffUser[] } | { status: "error" };

export async function listStaff(
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ListStaffOutcome> {
  const res = await authzFetch(`${deps.apiBase}/v1/identity/staff`, { method: "GET" }, deps.authz);
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { staff?: unknown };
    if (Array.isArray(body.staff)) return { status: "ok", staff: body.staff as StaffUser[] };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Create ------------------------------------------------------------------

/** i18n keys for client-side create-staff validation. */
export interface CreateStaffFieldErrors {
  email?: "staff.create.error.emailRequired" | "staff.create.error.emailInvalid";
  role?: "staff.create.error.roleRequired";
}

export interface CreateStaffFormValues {
  email: string;
  role: OperatorRole | "";
}

/** Validate the create-staff form. Empty object ⇒ ok to submit. */
export function validateCreateStaff(values: CreateStaffFormValues): CreateStaffFieldErrors {
  const errors: CreateStaffFieldErrors = {};
  const email = normalizeEmail(values.email);
  if (email.length === 0) errors.email = "staff.create.error.emailRequired";
  else if (!EMAIL_RE.test(email)) errors.email = "staff.create.error.emailInvalid";
  // EDGE-2: the role MUST be one of the operator roles — never mother/admin/blank.
  if (!OPERATOR_ROLES.includes(values.role as OperatorRole))
    errors.role = "staff.create.error.roleRequired";
  return errors;
}

/**
 * Create outcome. `invited` (AC-1) and `email_in_use` (EDGE-1) are backend
 * statuses; `error` is an FE-only transport fault. A non-admin attempt is
 * redirected by authzFetch (AC-3) and never resolves to a status here.
 */
export type CreateStaffOutcome =
  | { status: "invited"; user: StaffUser }
  | { status: "email_in_use" }
  | { status: "error" };

export async function submitCreateStaff(
  input: { email: string; role: OperatorRole },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CreateStaffOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/identity/staff`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: normalizeEmail(input.email), role: input.role }),
    },
    deps.authz,
  );
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { status?: unknown; user?: unknown };
    if (body.status === "invited" && body.user)
      return { status: "invited", user: body.user as StaffUser };
    if (body.status === "email_in_use") return { status: "email_in_use" };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Change role -------------------------------------------------------------

/**
 * Change-role outcome. `role_changed` (AC-4), `last_admin_protected` (EDGE-4),
 * and `not_found` are backend statuses; `error` is an FE-only transport fault.
 * The last-admin guard is enforced server-side (the admin-set lock) — the FE just
 * surfaces the refusal.
 */
export type ChangeRoleOutcome =
  | { status: "role_changed"; from: AppRole; to: OperatorRole }
  | { status: "last_admin_protected" }
  | { status: "not_found" }
  | { status: "error" };

export async function submitChangeRole(
  input: { id: string; role: OperatorRole },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ChangeRoleOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/identity/staff/${encodeURIComponent(input.id)}/role`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: input.role }),
    },
    deps.authz,
  );
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { status?: unknown; from?: unknown; to?: unknown };
    if (body.status === "role_changed")
      return { status: "role_changed", from: body.from as AppRole, to: body.to as OperatorRole };
    if (body.status === "last_admin_protected") return { status: "last_admin_protected" };
    if (body.status === "not_found") return { status: "not_found" };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Set password (invitee) --------------------------------------------------

/** i18n keys for client-side set-password validation (min 8 + confirm match). */
export interface SetPasswordFieldErrors {
  password?: "staff.accept.error.passwordTooShort";
  confirm?: "staff.accept.error.confirmMismatch";
}

export function validateSetPassword(values: {
  password: string;
  confirm: string;
}): SetPasswordFieldErrors {
  const errors: SetPasswordFieldErrors = {};
  if (values.password.length < PASSWORD_MIN)
    errors.password = "staff.accept.error.passwordTooShort";
  if (values.confirm !== values.password) errors.confirm = "staff.accept.error.confirmMismatch";
  return errors;
}

/**
 * Set-password outcome. `password_set` (AC-2) and `invite_expired_or_used`
 * (EDGE-3) are backend statuses; `error` is an FE-only transport fault. An
 * absent/empty token short-circuits to `invite_expired_or_used` without a network
 * call (tampered or missing link). This flow is NOT admin-gated — it is driven by
 * the single-use invite token_hash, so it uses a plain fetch (no authzFetch).
 */
export type SetPasswordOutcome =
  | { status: "password_set" }
  | { status: "invite_expired_or_used" }
  | { status: "error" };

export async function submitSetPassword(
  input: { tokenHash: string | null | undefined; password: string },
  deps: IdentityClientDeps,
): Promise<SetPasswordOutcome> {
  const tokenHash = (input.tokenHash ?? "").trim();
  if (tokenHash.length === 0) return { status: "invite_expired_or_used" };
  try {
    const doFetch = deps.fetch;
    const res = await doFetch(`${deps.apiBase}/v1/identity/staff/set-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tokenHash, password: input.password }),
    });
    if (!res.ok) return { status: "error" };
    const body = (await res.json()) as { status?: unknown };
    if (body.status === "password_set") return { status: "password_set" };
    if (body.status === "invite_expired_or_used") return { status: "invite_expired_or_used" };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}
