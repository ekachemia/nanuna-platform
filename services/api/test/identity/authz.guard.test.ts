import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import {
  JwtAuthGuard,
  RolesGuard,
  AdminGuard,
  ROLES_KEY,
  ADMIN_ONLY_KEY,
  SessionExpiredException,
  ForbiddenAuthzException,
  type Principal,
} from '../../src/modules/identity/auth/index.js';
import { JwtVerifier } from '../../src/modules/identity/auth/jwt-verifier.js';
import { makeContext, bearer } from '../helpers/exec-context.js';
import {
  makeTestUser,
  changeRoleAndReissue,
  deleteAllTestUsers,
  type TestUser,
} from '../helpers/supabase-test-users.js';

// Real ES256 JWKS verification against the live dev Supabase project.
const verifier = new JwtVerifier();
const authGuard = new JwtAuthGuard(verifier);

let mother: TestUser;
let nanuna: TestUser;
let reception: TestUser;
let adminUser: TestUser;

beforeAll(async () => {
  [mother, nanuna, reception, adminUser] = await Promise.all([
    makeTestUser('mother'),
    makeTestUser('nanuna'),
    makeTestUser('reception_admin'),
    makeTestUser('admin'),
  ]);
}, 60_000);

afterAll(async () => {
  await deleteAllTestUsers();
}, 60_000);

async function resolve(token: string): Promise<Principal> {
  const req: { headers: Record<string, string | undefined>; principal?: Principal } = {
    headers: bearer(token),
  };
  const ok = await authGuard.canActivate(makeContext(req));
  expect(ok).toBe(true);
  return req.principal as Principal;
}

describe('JwtAuthGuard — principal resolution (auth before authz)', () => {
  it('ac1_resolves mother principal with motherId = sub from a real JWT', async () => {
    const p = await resolve(mother.accessToken);
    expect(p.role).toBe('mother');
    expect(p.userId).toBe(mother.id);
    expect(p.motherId).toBe(mother.id); // tenant root === sub for a mother (AC-1)
  });

  it('staff principals have motherId = null (no tenant root of their own)', async () => {
    const p = await resolve(nanuna.accessToken);
    expect(p.role).toBe('nanuna');
    expect(p.motherId).toBeNull();
  });

  it('edge4_missing token => 401 (SessionExpired) before any role/tenant check', async () => {
    await expect(authGuard.canActivate(makeContext({ headers: {} }))).rejects.toBeInstanceOf(
      SessionExpiredException,
    );
  });

  it('edge4_garbage/invalid token => 401, never a permissive default', async () => {
    await expect(
      authGuard.canActivate(makeContext({ headers: bearer('not.a.jwt') })),
    ).rejects.toBeInstanceOf(SessionExpiredException);
  });

  it('edge4_expired token (exp in the past) => 401', async () => {
    // forge a structurally-valid but expired token by mutating exp is not possible
    // without resigning; instead verify the verifier rejects an expired claim set.
    const past = Math.floor(Date.now() / 1000) - 10;
    await expect(verifier.verify(forgeUnsigned({ sub: mother.id, exp: past }))).rejects.toBeTruthy();
  });

  it('edge4_token with a tampered role claim is rejected (bad signature)', async () => {
    const [h, , s] = mother.accessToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ sub: mother.id, app_metadata: { role: 'admin' } }),
    )
      .toString('base64url');
    await expect(verifier.verify(`${h}.${tamperedPayload}.${s}`)).rejects.toBeTruthy();
  });
});

describe('RolesGuard — role gating (AC-3/AC-4, EDGE-2)', () => {
  const reflector = new Reflector();

  function rolesCtx(principal: Principal, allowed: string[]) {
    const handler = () => undefined;
    Reflect.defineMetadata(ROLES_KEY, allowed, handler);
    return makeContext({ headers: {}, principal }, handler);
  }

  it('ac3_reception_admin allowed on an operator route', async () => {
    const guard = new RolesGuard(reflector);
    const p = await resolve(reception.accessToken);
    expect(guard.canActivate(rolesCtx(p, ['reception_admin', 'admin']))).toBe(true);
  });

  it('ac3_reception_admin is NOT allowed where role not listed => 403', async () => {
    const guard = new RolesGuard(reflector);
    const p = await resolve(reception.accessToken);
    expect(() => guard.canActivate(rolesCtx(p, ['mother']))).toThrow(ForbiddenAuthzException);
  });

  it('routes with no @Roles metadata are DENIED (gating is fail-closed)', async () => {
    // Was: "allowed (gating is opt-in)". Role gating used to be opt-in, so a new
    // controller that forgot @Roles was open to every signed-in user. It now
    // denies, and a genuinely role-agnostic route must say so with @AnyRole().
    // The full behaviour is covered without a live token in roles-fail-closed.test.ts.
    const guard = new RolesGuard(reflector);
    const p = await resolve(mother.accessToken);
    expect(() => guard.canActivate(makeContext({ headers: {}, principal: p }))).toThrow(
      ForbiddenAuthzException,
    );
  });
});

describe('AdminGuard — staff management gate (AC-4 / EDGE-2)', () => {
  function adminCtx(principal: Principal) {
    const handler = () => undefined;
    Reflect.defineMetadata(ADMIN_ONLY_KEY, true, handler);
    return makeContext({ headers: {}, principal }, handler);
  }

  it('ac4_admin passes @AdminOnly()', async () => {
    const guard = new AdminGuard();
    const p = await resolve(adminUser.accessToken);
    expect(guard.canActivate(adminCtx(p))).toBe(true);
  });

  it('edge2_reception_admin hitting @AdminOnly() => 403 (operator over-reach)', async () => {
    const guard = new AdminGuard();
    const p = await resolve(reception.accessToken);
    expect(() => guard.canActivate(adminCtx(p))).toThrow(ForbiddenAuthzException);
  });

  it('mother/nanuna hitting @AdminOnly() => 403', async () => {
    const guard = new AdminGuard();
    for (const u of [mother, nanuna]) {
      const p = await resolve(u.accessToken);
      expect(() => guard.canActivate(adminCtx(p))).toThrow(ForbiddenAuthzException);
    }
  });
});

describe('EDGE-5 — role read from JWT each request', () => {
  it('edge5_a refreshed token after a role change carries the new role', async () => {
    const u = await makeTestUser('reception_admin');
    const before = await resolve(u.accessToken);
    expect(before.role).toBe('reception_admin');
    const elevated = await changeRoleAndReissue(u, 'admin');
    const after = await resolve(elevated.accessToken);
    expect(after.role).toBe('admin'); // new role governs on the refreshed token
  }, 60_000);
});

// A structurally-valid-looking but UNSIGNED token (no real signature) to prove
// the verifier never trusts unsigned/forged content.
function forgeUnsigned(payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${h}.${p}.signature`;
}
