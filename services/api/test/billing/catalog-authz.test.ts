import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import {
  JwtAuthGuard,
  RolesGuard,
  ROLES_KEY,
} from '../../src/modules/identity/auth/index.js';
import { CatalogController } from '../../src/modules/billing/catalog.controller.js';

// ---------------------------------------------------------------------------
// us_cafe_retail_catalog [layer=be] — controller authorization WIRING (§3, AC-4).
//
// The RolesGuard mechanism itself is proven generically in
// test/identity/authz.guard.test.ts (a non-listed role => 403). THIS test proves
// the catalog controller is actually WIRED to that boundary: it carries
// JwtAuthGuard + RolesGuard and @Roles('reception_admin','admin') at the class
// level, so EVERY route (create / edit / (de)activate / list) inherits the
// operator-only gate. A mother / nanuna therefore hits the tested guard and is
// rejected with 403 before any handler runs (threat model: price tampering).
//
// Structural assertion (no DB) — complements catalog-rls.test.ts, which proves
// the Postgres RLS backstop independently.
// ---------------------------------------------------------------------------

describe('ac4_catalog controller is wired to the operator-only guard boundary (§3, AC-4)', () => {
  const reflector = new Reflector();

  it('ac4_controller carries JwtAuthGuard + RolesGuard on the class', () => {
    const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, CatalogController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
  });

  it('ac4_@Roles metadata on the class admits ONLY reception_admin/admin (no mother/nanuna)', () => {
    const roles = reflector.get<string[]>(ROLES_KEY, CatalogController) ?? [];
    expect([...roles].sort()).toEqual(['admin', 'reception_admin']);
    expect(roles).not.toContain('mother');
    expect(roles).not.toContain('nanuna');
  });

  it('ac4_every route method inherits the class-level @Roles gate (create/list/update)', () => {
    // Class-level @Roles applies to all routes; assert no method DOWNGRADES the
    // gate (e.g. a per-method @Roles that re-admits a non-operator). getAllAndOverride
    // would surface a method-level override; here none should widen access.
    const proto = CatalogController.prototype as Record<string, unknown>;
    for (const method of ['create', 'list', 'update']) {
      expect(typeof proto[method]).toBe('function');
      const methodRoles = reflector.get<string[]>(ROLES_KEY, proto[method] as object);
      // No method-level override → undefined (class gate governs). If present, it
      // must not admit a non-operator.
      if (methodRoles) {
        expect(methodRoles).not.toContain('mother');
        expect(methodRoles).not.toContain('nanuna');
      }
    }
  });
});
