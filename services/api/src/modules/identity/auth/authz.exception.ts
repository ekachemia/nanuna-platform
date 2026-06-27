import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * 401 — no/expired/invalid session (EDGE-4). Surfaced uniformly as
 * `{ status: 'session_expired' }` → UI routes to /login?expired=1.
 * Thrown BEFORE any role/tenant check; never a permissive default.
 */
export class SessionExpiredException extends HttpException {
  constructor() {
    super({ status: 'session_expired' }, HttpStatus.UNAUTHORIZED);
  }
}

/**
 * 403 — authenticated but not authorized (role denied, foreign/missing tenant
 * row, nanuna not assigned). Surfaced uniformly as `{ status: 'forbidden' }`.
 *
 * A foreign row and a missing row throw the SAME exception so there is no
 * enumeration oracle (EDGE-1): a valid id is never sufficient to learn a row
 * exists.
 */
export class ForbiddenAuthzException extends HttpException {
  constructor() {
    super({ status: 'forbidden' }, HttpStatus.FORBIDDEN);
  }
}
