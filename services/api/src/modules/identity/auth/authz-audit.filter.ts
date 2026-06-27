import {
  Catch,
  Injectable,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ForbiddenAuthzException, SessionExpiredException } from './authz.exception.js';
import {
  AccessDeniedAuditService,
  type DenialReason,
} from './access-denied-audit.service.js';
import type { AuthedRequest } from './principal.js';

/**
 * Centralized authz-denial filter (AC-6). Catches the uniform authz exceptions,
 * writes the AUDIT_LOG `access.denied` event, and returns the uniform HTTP shape
 * ({status:'forbidden'} / {status:'session_expired'}).
 *
 * Foreign-vs-missing rows already throw the SAME ForbiddenAuthzException
 * upstream, so the response is identical (anti-enumeration, EDGE-1). The denial
 * is recorded BEFORE the response is sent; no tenant data is ever in the body.
 */
@Injectable()
@Catch(ForbiddenAuthzException, SessionExpiredException)
export class AuthzAuditFilter implements ExceptionFilter {
  constructor(private readonly audit: AccessDeniedAuditService) {}

  async catch(
    exception: ForbiddenAuthzException | SessionExpiredException,
    host: ArgumentsHost,
  ): Promise<void> {
    const http = host.switchToHttp();
    const req = http.getRequest<AuthedRequest & { route?: { path?: string }; path?: string }>();
    const res = http.getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();

    const unauthenticated = exception instanceof SessionExpiredException;
    const reason: DenialReason = unauthenticated ? 'unauthenticated' : 'tenant_scope';

    await this.audit.recordDenied({
      actorUserId: unauthenticated ? null : (req.principal?.userId ?? null),
      // resource TYPE from the route path — never an owner id or row data
      entity: routeEntity(req.route?.path ?? req.path),
      reason,
    });

    const status = exception.getStatus();
    res.status(status).json(exception.getResponse());
  }
}

/** Derive a non-leaking resource type from the route path (e.g. /v1/children/:id → 'children'). */
function routeEntity(path: string | undefined): string {
  if (!path) return 'unknown';
  const seg = path
    .split('/')
    .filter((s) => s && !s.startsWith(':') && s !== 'v1' && s !== 'api');
  return seg[seg.length - 1] ?? 'unknown';
}
