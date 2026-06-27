import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, ADMIN_ONLY_KEY } from './decorators.js';
import { ForbiddenAuthzException } from './authz.exception.js';
import type { AppRole, AuthedRequest, Principal } from './principal.js';

function principalOf(ctx: ExecutionContext): Principal {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.principal) {
    // No principal ⇒ JwtAuthGuard did not run/passed nothing ⇒ deny (fail-closed).
    throw new ForbiddenAuthzException();
  }
  return req.principal;
}

/**
 * Enforces @Roles(...). If the route declares allowed roles and the principal's
 * role isn't among them ⇒ 403 (AC-3/AC-4, EDGE-2). Routes with no @Roles
 * metadata are not gated by role here (gating is opt-in; tenant scope still applies).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<AppRole[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!allowed || allowed.length === 0) return true;
    const principal = principalOf(ctx);
    if (!allowed.includes(principal.role)) throw new ForbiddenAuthzException();
    return true;
  }
}

/**
 * Enforces @AdminOnly(). Only role 'admin' passes ⇒ 403 otherwise (AC-4,
 * EDGE-2). This is the gate `us_staff_accounts` consumes for staff management.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly reflector?: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    // If the route opts out of @AdminOnly, AdminGuard is a no-op; when used as a
    // route-level guard without the marker, it still enforces admin (explicit use).
    const marked = this.reflector
      ? this.reflector.getAllAndOverride<boolean | undefined>(ADMIN_ONLY_KEY, [
          ctx.getHandler(),
          ctx.getClass(),
        ])
      : true;
    if (marked === false) return true;
    const principal = principalOf(ctx);
    if (principal.role !== 'admin') throw new ForbiddenAuthzException();
    return true;
  }
}
