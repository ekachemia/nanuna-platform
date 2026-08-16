import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, ADMIN_ONLY_KEY, ANY_ROLE_KEY } from './decorators.js';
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
 * Enforces @Roles(...). If the principal's role isn't among the allowed ones ⇒ 403
 * (AC-3/AC-4, EDGE-2).
 *
 * FAIL-CLOSED: a route protected by this guard that declares NO roles is denied.
 * Role gating used to be opt-in, so forgetting @Roles on a new controller left it
 * open to every signed-in user — including a mother reaching a reception-only
 * route — with nothing to warn you. A route that really is role-agnostic must now
 * say so with @AnyRole(), which is visible in review; an omission is a 403 you
 * notice on the first request instead of a hole you find years later.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<AppRole[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (
      this.reflector.getAllAndOverride<boolean | undefined>(ANY_ROLE_KEY, [
        ctx.getHandler(),
        ctx.getClass(),
      ])
    ) {
      // Explicitly role-agnostic. Still requires a valid session (JwtAuthGuard).
      return true;
    }
    // Nothing declared ⇒ deny. See the fail-closed note above.
    if (!allowed || allowed.length === 0) throw new ForbiddenAuthzException();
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
