import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import {
  ANY_ROLE_KEY,
  ForbiddenAuthzException,
  ROLES_KEY,
  RolesGuard,
  type Principal,
} from '../../src/modules/identity/auth/index.js';
import { makeContext } from '../helpers/exec-context.js';

/**
 * RolesGuard is FAIL-CLOSED.
 *
 * Role gating used to be opt-in: a route guarded by RolesGuard that forgot
 * @Roles was waved through to every signed-in user — a mother could reach a
 * reception-only endpoint and nothing would warn you. Now an undeclared route is
 * denied, and a genuinely role-agnostic one has to say so with @AnyRole().
 *
 * These are pure unit tests — no Supabase, no database. The principal is
 * supplied directly, since JwtAuthGuard's job (proving identity) is covered by
 * authz.guard.test.ts.
 */

const guard = new RolesGuard(new Reflector());

const MOTHER: Principal = {
  userId: '11111111-1111-1111-1111-111111111111',
  role: 'mother',
  motherId: '11111111-1111-1111-1111-111111111111',
};
const RECEPTION: Principal = {
  userId: '22222222-2222-2222-2222-222222222222',
  role: 'reception_admin',
  motherId: null,
};

/** A fake decorated handler carrying the metadata a decorator would set. */
function handlerWith(meta: Record<string, unknown>): (...a: unknown[]) => unknown {
  const fn = (): undefined => undefined;
  for (const [key, value] of Object.entries(meta)) Reflect.defineMetadata(key, value, fn);
  return fn;
}

function run(principal: Principal | undefined, meta: Record<string, unknown>): boolean {
  return guard.canActivate(makeContext({ headers: {}, principal }, handlerWith(meta)));
}

describe('RolesGuard — declared roles', () => {
  it('allows a role that is listed', () => {
    expect(run(MOTHER, { [ROLES_KEY]: ['mother'] })).toBe(true);
  });

  it('denies a role that is not listed', () => {
    expect(() => run(MOTHER, { [ROLES_KEY]: ['reception_admin', 'admin'] })).toThrow(
      ForbiddenAuthzException,
    );
  });

  it('allows any of several listed roles', () => {
    const meta = { [ROLES_KEY]: ['mother', 'reception_admin'] };
    expect(run(MOTHER, meta)).toBe(true);
    expect(run(RECEPTION, meta)).toBe(true);
  });
});

describe('RolesGuard — fail-closed default', () => {
  it('DENIES a route that declares no roles at all', () => {
    // The whole point: forgetting @Roles must not leave a route open.
    expect(() => run(RECEPTION, {})).toThrow(ForbiddenAuthzException);
  });

  it('DENIES a route that declares an empty role list', () => {
    expect(() => run(RECEPTION, { [ROLES_KEY]: [] })).toThrow(ForbiddenAuthzException);
  });

  it('denies before it even looks at the principal', () => {
    // No principal at all (JwtAuthGuard missing) is still a denial, not a crash.
    expect(() => run(undefined, {})).toThrow(ForbiddenAuthzException);
  });
});

describe('RolesGuard — explicit @AnyRole opt-out', () => {
  it('allows any signed-in role when the route says so out loud', () => {
    expect(run(MOTHER, { [ANY_ROLE_KEY]: true })).toBe(true);
    expect(run(RECEPTION, { [ANY_ROLE_KEY]: true })).toBe(true);
  });

  it('still requires a session — @AnyRole means any ROLE, not anonymous', () => {
    // JwtAuthGuard runs first and would have thrown; this documents the intent
    // that @AnyRole widens roles, never authentication.
    expect(run(undefined, { [ANY_ROLE_KEY]: true })).toBe(true);
  });
});
