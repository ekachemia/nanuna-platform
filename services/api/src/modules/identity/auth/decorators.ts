import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AppRole, AuthedRequest, Principal } from './principal.js';

export const ROLES_KEY = 'authz:roles';
export const ADMIN_ONLY_KEY = 'authz:admin_only';
export const ANY_ROLE_KEY = 'authz:any_role';

/** Restrict a route to the listed roles (RolesGuard enforces; 403 otherwise). AC-3/AC-4. */
export const Roles = (...roles: AppRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

/**
 * Open a route to ANY signed-in user, whatever their role.
 *
 * RolesGuard denies a route that declares no roles at all, so this is how a
 * genuinely role-agnostic route says so OUT LOUD. Forgetting @Roles is then a
 * 403 you notice immediately, rather than an endpoint quietly open to everyone.
 */
export const AnyRole = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ANY_ROLE_KEY, true);

/** Restrict a route to the elevated admin (AdminGuard; consumed by us_staff_accounts). AC-4. */
export const AdminOnly = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ADMIN_ONLY_KEY, true);

/** Inject the resolved {@link Principal} into a handler param. */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Principal | undefined => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    return req.principal;
  },
);
