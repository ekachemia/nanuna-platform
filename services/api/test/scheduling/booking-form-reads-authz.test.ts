import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import {
  JwtAuthGuard,
  RolesGuard,
  ROLES_KEY,
  ForbiddenAuthzException,
  type Principal,
} from '../../src/modules/identity/auth/index.js';
import { JwtVerifier } from '../../src/modules/identity/auth/jwt-verifier.js';
import { bearer } from '../helpers/exec-context.js';
import {
  makeTestUser,
  deleteAllTestUsers,
  type TestUser,
} from '../helpers/supabase-test-users.js';
import { SchedulingController } from '../../src/modules/scheduling/scheduling.controller.js';
import { ProvidersController } from '../../src/modules/scheduling/providers.controller.js';
import { RoomsController } from '../../src/modules/scheduling/rooms.controller.js';
import { effectiveListStatus } from '../../src/modules/scheduling/list-status.js';

// ---------------------------------------------------------------------------
// us_book_appointment [layer=be] — the booking form must READ the active catalog
// + provider/room lists (us_service_catalog AC-4, us_book_appointment DEP-1 /
// ux.md slot picker role=mother). The merged GET endpoints were operator-only and
// 403'd a mother; this fix relaxes ONLY the GET (list) guard so an authenticated
// mother may read, while WRITES stay operator-only.
//
// This test proves, against the LIVE dev Supabase JWKS (real ES256 tokens):
//   - a mother PASSES the RolesGuard on GET /list (was 403 → now allowed);
//   - a mother is 403 on create / update / deactivate / reactivate (writes intact);
//   - operator (reception_admin) passes on every route (unchanged);
//   - a mother's list read is scoped to the ACTIVE set — she cannot widen to
//     inactive/all via ?status= (effectiveListStatus), so no inactive resource is
//     exposed to a mother (AC-4 "booking form source" = active, bookable).
//
// The RolesGuard mechanism itself is proven generically in
// test/identity/authz.guard.test.ts; here we drive the guard through the REAL
// controller handlers + classes so the wiring (class @Roles admits mother; method
// @Roles on writes overrides back to operator-only) is exercised end to end. No
// row writes — every seeded auth user is removed in afterAll.
// ---------------------------------------------------------------------------

const verifier = new JwtVerifier();
const authGuard = new JwtAuthGuard(verifier);
const rolesGuard = new RolesGuard(new Reflector());
const reflector = new Reflector();

let mother: TestUser;
let operator: TestUser; // reception_admin

beforeAll(async () => {
  [mother, operator] = await Promise.all([
    makeTestUser('mother'),
    makeTestUser('reception_admin'),
  ]);
}, 60_000);

afterAll(async () => {
  await deleteAllTestUsers();
}, 60_000);

async function resolve(token: string): Promise<Principal> {
  const req: { headers: Record<string, string | undefined>; principal?: Principal } = {
    headers: bearer(token),
  };
  const ok = await authGuard.canActivate(routeCtx(req, () => undefined, class {}));
  expect(ok).toBe(true);
  return req.principal as Principal;
}

/**
 * A real-shaped ExecutionContext whose getHandler / getClass return the ACTUAL
 * controller method + controller class, so RolesGuard's
 * getAllAndOverride(ROLES_KEY, [handler, class]) resolves the same metadata the
 * NestJS runtime would (method @Roles overriding class @Roles).
 */
function routeCtx(
  req: { headers?: Record<string, string | undefined>; principal?: Principal },
  handler: (...args: unknown[]) => unknown,
  cls: new (...args: never[]) => unknown,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: <T>() => req as unknown as T,
      getResponse: <T>() => ({}) as T,
      getNext: <T>() => (() => undefined) as unknown as T,
    }),
    getHandler: () => handler,
    getClass: () => cls,
    getType: () => 'http',
    getArgs: () => [],
    getArgByIndex: () => undefined,
    switchToRpc: () => ({}) as never,
    switchToWs: () => ({}) as never,
  } as unknown as ExecutionContext;
}

const controllers = [
  { name: 'services', ctrl: SchedulingController },
  { name: 'providers', ctrl: ProvidersController },
  { name: 'rooms', ctrl: RoomsController },
] as const;

const writeMethods = ['create', 'update', 'deactivate', 'reactivate'] as const;

describe('booking-form reads — controller authz wiring (§3, AC-4, DEP-1)', () => {
  it('every scheduling read controller carries JwtAuthGuard + RolesGuard on the class', () => {
    for (const { ctrl } of controllers) {
      const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, ctrl) ?? [];
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);
    }
  });

  it('class-level @Roles admits mother alongside operators (the GET-read boundary)', () => {
    for (const { ctrl } of controllers) {
      const roles = reflector.get<string[]>(ROLES_KEY, ctrl) ?? [];
      expect([...roles].sort()).toEqual(['admin', 'mother', 'reception_admin']);
    }
  });

  it('list() has no method-level @Roles override — it inherits the class gate (mother allowed)', () => {
    for (const { ctrl } of controllers) {
      const proto = ctrl.prototype as Record<string, unknown>;
      expect(typeof proto.list).toBe('function');
      const listRoles = reflector.get<string[]>(ROLES_KEY, proto.list as object);
      expect(listRoles).toBeUndefined();
    }
  });

  it('every WRITE method carries a method-level @Roles that EXCLUDES mother/nanuna', () => {
    for (const { ctrl } of controllers) {
      const proto = ctrl.prototype as Record<string, unknown>;
      for (const method of writeMethods) {
        expect(typeof proto[method]).toBe('function');
        const roles = reflector.get<string[]>(ROLES_KEY, proto[method] as object);
        expect(roles, `${method} must be operator-only`).toBeDefined();
        expect([...roles!].sort()).toEqual(['admin', 'reception_admin']);
        expect(roles).not.toContain('mother');
        expect(roles).not.toContain('nanuna');
      }
    }
  });
});

describe('booking-form reads — runtime guard behavior on real JWTs (§3, AC-4)', () => {
  it('a mother PASSES the RolesGuard on GET list (was 403 → now 200-eligible)', async () => {
    const p = await resolve(mother.accessToken);
    expect(p.role).toBe('mother');
    for (const { ctrl } of controllers) {
      const list = (ctrl.prototype as Record<string, (...a: unknown[]) => unknown>).list;
      const ctx = routeCtx({ principal: p }, list, ctrl);
      expect(rolesGuard.canActivate(ctx)).toBe(true);
    }
  });

  it('a mother is 403 on every WRITE (create / update / deactivate / reactivate)', async () => {
    const p = await resolve(mother.accessToken);
    for (const { ctrl } of controllers) {
      const proto = ctrl.prototype as Record<string, (...a: unknown[]) => unknown>;
      for (const method of writeMethods) {
        const ctx = routeCtx({ principal: p }, proto[method]!, ctrl);
        expect(() => rolesGuard.canActivate(ctx)).toThrow(ForbiddenAuthzException);
      }
    }
  });

  it('an operator (reception_admin) passes on EVERY route — reads and writes (unchanged)', async () => {
    const p = await resolve(operator.accessToken);
    expect(p.role).toBe('reception_admin');
    for (const { ctrl } of controllers) {
      const proto = ctrl.prototype as Record<string, (...a: unknown[]) => unknown>;
      for (const method of ['list', ...writeMethods] as const) {
        const ctx = routeCtx({ principal: p }, proto[method]!, ctrl);
        expect(rolesGuard.canActivate(ctx)).toBe(true);
      }
    }
  });
});

describe('booking-form reads — a mother sees only the ACTIVE set (AC-4, no inactive leak)', () => {
  const motherP: Principal = { userId: 'm', role: 'mother', motherId: 'm' };
  const operatorP: Principal = { userId: 'o', role: 'reception_admin', motherId: null };

  it('a mother is forced to active regardless of the requested ?status=', () => {
    expect(effectiveListStatus('active', motherP)).toBe('active');
    expect(effectiveListStatus('inactive', motherP)).toBe('active'); // cannot widen to inactive
    expect(effectiveListStatus('all', motherP)).toBe('active'); // cannot widen to all
  });

  it('an operator keeps the requested status (active | inactive | all)', () => {
    expect(effectiveListStatus('active', operatorP)).toBe('active');
    expect(effectiveListStatus('inactive', operatorP)).toBe('inactive');
    expect(effectiveListStatus('all', operatorP)).toBe('all');
  });
});
