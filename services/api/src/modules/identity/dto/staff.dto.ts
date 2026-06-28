import { z } from 'zod';

/**
 * Typed contract for us_staff_accounts (see stories/us_staff_accounts/tech.md
 * §Typed Contract Slot). Staff are PROVISIONED by an admin, never self-signed-up
 * (spec D-2): the admin supplies an email + a target operator role; the `role` is
 * set server-side only, the password is set by the invitee via the invite link.
 */

export type AppRole = 'mother' | 'reception_admin' | 'nanuna' | 'admin';
/** Roles an admin may mint via this flow — `mother`/`admin` are NOT mintable (EDGE-2). */
export type OperatorRole = Extract<AppRole, 'reception_admin' | 'nanuna'>;

// POST /v1/identity/staff  (AdminGuard: role=admin) ---------------------------
// Email normalized (trim + lowercase) so uniqueness is case-insensitive across
// all roles (EDGE-1). The target role is constrained to operator roles at the
// schema boundary so `mother`/`admin`/unknown are rejected before any work (EDGE-2).
export const CreateStaffRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(['reception_admin', 'nanuna']),
});
export type CreateStaffRequest = z.infer<typeof CreateStaffRequest>;

export interface StaffUser {
  id: string;
  email: string;
  role: OperatorRole | 'admin';
  /** active once a password has been set via the invite (AC-2). */
  status: 'invite_pending' | 'active';
  createdAt: string;
}

export type CreateStaffResult =
  | { status: 'invited'; user: StaffUser } // AC-1: created + invite emailed
  | { status: 'email_in_use' }; // EDGE-1

// POST /v1/identity/staff/set-password (called with an invite session) --------
// Driven by the emailed invite link's single-use token_hash. Password min 8
// (inherited us_mother_signup D-4). The admin never sees this value (D-2).
export const SetStaffPasswordRequest = z.object({
  /** Single-use invite token_hash from the emailed link (Supabase invite). */
  tokenHash: z.string().min(1),
  password: z.string().min(8),
});
export type SetStaffPasswordRequest = z.infer<typeof SetStaffPasswordRequest>;

export type SetStaffPasswordResult =
  | { status: 'password_set' } // AC-2 → account usable
  | { status: 'invite_expired_or_used' }; // EDGE-3

// PATCH /v1/identity/staff/:id/role (AdminGuard: role=admin) -------------------
// A role change may only move BETWEEN operator roles (EDGE-2): it never mints
// `admin` and never demotes the last `admin` (EDGE-4, enforced server-side).
export const ChangeRoleRequest = z.object({
  role: z.enum(['reception_admin', 'nanuna']),
});
export type ChangeRoleRequest = z.infer<typeof ChangeRoleRequest>;

export type ChangeRoleResult =
  | { status: 'role_changed'; from: AppRole; to: OperatorRole } // AC-4 (before/after audited)
  | { status: 'last_admin_protected' } // EDGE-4
  | { status: 'not_found' };

// GET /v1/identity/staff  (AdminGuard) — admin Staff list ---------------------
export interface ListStaffResponse {
  staff: StaffUser[];
}
