/**
 * Canonical roles for the §3 authz matrix.
 *
 * MUST stay in lockstep with `UserRole` in `@nanuna/types`, the Postgres
 * `user_role` enum (supabase/migrations/0001_init_identity.sql), and the Drizzle
 * `userRole` enum (src/db/schema/users.ts). Mirrored here rather than imported so
 * the cross-cutting auth contract has no compile-time coupling to the workspace
 * types-package build (same pattern as src/db/schema/users.ts).
 */
export type AppRole = 'mother' | 'reception_admin' | 'nanuna' | 'admin';

/**
 * Resolved once per request from the Supabase JWT by {@link JwtAuthGuard}.
 * It is the ONLY source of tenant scope (AC-5 / D-1) — never trust a
 * client-supplied id.
 */
export interface Principal {
  /** JWT `sub` */
  userId: string;
  /** JWT `app_metadata.role` */
  role: AppRole;
  /** = userId when role === 'mother'; null for staff (no tenant root of their own) */
  motherId: string | null;
}

/** Express request augmented with the resolved principal. */
export interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  principal?: Principal;
}
