import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AppRole, AuthedRequest, Principal } from './principal.js';

export const ROLES_KEY = 'authz:roles';
export const ADMIN_ONLY_KEY = 'authz:admin_only';

/** Restrict a route to the listed roles (RolesGuard enforces; 403 otherwise). AC-3/AC-4. */
export const Roles = (...roles: AppRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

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
