/**
 * The §3 authz spine — the reusable contract every other NestJS module imports.
 *
 * Two-layer enforcement (D-3): these guards/helpers (app layer) + the Postgres
 * RLS templates in supabase/migrations/0002_authz_rls.sql (data boundary).
 */
export type { AppRole, Principal, AuthedRequest } from './principal.js';
export { JwtVerifier } from './jwt-verifier.js';
export { JwtAuthGuard } from './jwt-auth.guard.js';
export { RolesGuard, AdminGuard } from './roles.guard.js';
export {
  Roles,
  AnyRole,
  AdminOnly,
  CurrentPrincipal,
  ROLES_KEY,
  ANY_ROLE_KEY,
  ADMIN_ONLY_KEY,
} from './decorators.js';
export {
  TenantScopeService,
  type TenantFilter,
} from './tenant-scope.js';
export {
  AccessDeniedAuditService,
  type AccessDeniedInput,
  type DenialReason,
} from './access-denied-audit.service.js';
export { AuthzAuditFilter } from './authz-audit.filter.js';
export { SessionExpiredException, ForbiddenAuthzException } from './authz.exception.js';
