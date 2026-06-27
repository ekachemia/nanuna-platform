import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { JwtVerifier } from './jwt-verifier.js';
import { SessionExpiredException } from './authz.exception.js';
import type { AuthedRequest } from './principal.js';

/**
 * Resolves the request Principal from the Supabase JWT and attaches it to the
 * request. Runs BEFORE any role/tenant check; no/expired/invalid token ⇒ 401
 * (SessionExpired), never a permissive default (EDGE-4).
 *
 * Apply globally (or per-controller) ahead of RolesGuard/AdminGuard.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly verifier: JwtVerifier) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = extractBearer(req.headers.authorization);
    if (!token) throw new SessionExpiredException();
    try {
      req.principal = await this.verifier.verify(token);
    } catch {
      // any verification failure (missing/expired/invalid/tampered) ⇒ 401
      throw new SessionExpiredException();
    }
    return true;
  }
}

function extractBearer(header: string | string[] | undefined): string | null {
  const h = Array.isArray(header) ? header[0] : header;
  if (!h) return null;
  const [scheme, value] = h.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !value) return null;
  return value;
}
