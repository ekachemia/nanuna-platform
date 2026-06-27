import { describe, expect, it } from 'vitest';
import {
  ForbiddenAuthzException,
  type Principal,
} from '../../src/modules/identity/auth/index.js';
import { TenantScopeService } from '../../src/modules/identity/auth/tenant-scope.js';

const motherA: Principal = { userId: 'aaaaaaaa-0000-0000-0000-000000000001', role: 'mother', motherId: 'aaaaaaaa-0000-0000-0000-000000000001' };
const motherB: Principal = { userId: 'bbbbbbbb-0000-0000-0000-000000000002', role: 'mother', motherId: 'bbbbbbbb-0000-0000-0000-000000000002' };
const nanuna: Principal = { userId: 'cccccccc-0000-0000-0000-000000000003', role: 'nanuna', motherId: null };

describe('TenantScope.scopeToTenant — session-derived mother_id (AC-1/AC-5/D-1)', () => {
  const svc = new TenantScopeService(/* db not needed for these units */ undefined as never);

  it('ac1_injects mother_id = principal.motherId for a mother', () => {
    const filter = svc.tenantFilter(motherA);
    expect(filter).toEqual({ column: 'mother_id', value: motherA.motherId });
  });

  it('ac5_client-supplied mother_id is ignored — only the session id is used', () => {
    // Even when a caller passes a foreign id, the effective scope is the session's.
    const filter = svc.resolveScope(motherA, { clientMotherId: motherB.motherId! });
    expect(filter.value).toBe(motherA.motherId);
    expect(filter.value).not.toBe(motherB.motherId);
  });

  it('ac5_a differing client mother_id never widens access', () => {
    expect(() => svc.assertClientScopeNotWidened(motherA, motherB.motherId!)).toThrow(
      ForbiddenAuthzException,
    );
  });

  it('ac5_a matching client mother_id is accepted (no widening)', () => {
    expect(() => svc.assertClientScopeNotWidened(motherA, motherA.motherId!)).not.toThrow();
  });

  it('staff principal (no motherId) cannot derive a mother tenant filter', () => {
    expect(() => svc.tenantFilter(nanuna)).toThrow(ForbiddenAuthzException);
  });
});

describe('TenantScope.assertOwned — ownership re-check, foreign==missing (EDGE-1)', () => {
  const svc: TenantScopeService = new TenantScopeService(undefined as never);

  it('ac1_a row owned by the session mother passes', () => {
    expect(() => svc.assertOwned({ motherId: motherA.motherId! }, motherA)).not.toThrow();
  });

  it('edge1_a foreign row throws the SAME Forbidden as a missing row (no enumeration)', () => {
    let foreignErr: unknown;
    let missingErr: unknown;
    try {
      svc.assertOwned({ motherId: motherB.motherId! }, motherA);
    } catch (e) {
      foreignErr = e;
    }
    try {
      svc.assertOwned(null, motherA);
    } catch (e) {
      missingErr = e;
    }
    expect(foreignErr).toBeInstanceOf(ForbiddenAuthzException);
    expect(missingErr).toBeInstanceOf(ForbiddenAuthzException);
    // identical surface — no oracle distinguishing "exists but foreign" from "missing"
    expect((foreignErr as ForbiddenAuthzException).getResponse()).toEqual(
      (missingErr as ForbiddenAuthzException).getResponse(),
    );
  });
});
