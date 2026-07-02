import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { JwtAuthGuard, RolesGuard, ROLES_KEY } from '../../src/modules/identity/auth/index.js';
import { LineItemsController } from '../../src/modules/billing/line-items.controller.js';

// ---------------------------------------------------------------------------
// us_post_charges [layer=be] — controller authorization WIRING (§3, AC-4).
//
// The RolesGuard mechanism is proven generically in
// test/identity/authz.guard.test.ts (a non-listed role => 403). THIS test proves
// the line-items controller is actually WIRED to that boundary: it carries
// JwtAuthGuard + RolesGuard, the POST (reception charge) admits ONLY
// reception_admin/admin (a mother/nanuna hits the guard and is 403'd before any
// handler runs — threat model: non-operator posting charges), and the GET tab
// read additionally admits 'mother' (she reads her OWN tab, RLS-scoped).
//
// Structural assertion (no DB) — complements line-items-rls.test.ts, which proves
// the Postgres RLS backstop independently.
// ---------------------------------------------------------------------------

describe('ac4_line-items controller is wired to the operator-only guard boundary (§3, AC-4)', () => {
  const reflector = new Reflector();

  it('ac4_controller carries JwtAuthGuard + RolesGuard on the class', () => {
    const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, LineItemsController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
  });

  it('ac4_POST (reception charge) admits ONLY reception_admin/admin (no mother/nanuna)', () => {
    const proto = LineItemsController.prototype as Record<string, unknown>;
    const roles = reflector.get<string[]>(ROLES_KEY, proto.post as object) ?? [];
    expect([...roles].sort()).toEqual(['admin', 'reception_admin']);
    expect(roles).not.toContain('mother');
    expect(roles).not.toContain('nanuna');
  });

  it('ac4_GET (tab read) admits operators + mother (her own tab), never nanuna', () => {
    const proto = LineItemsController.prototype as Record<string, unknown>;
    const roles = reflector.get<string[]>(ROLES_KEY, proto.list as object) ?? [];
    expect([...roles].sort()).toEqual(['admin', 'mother', 'reception_admin']);
    expect(roles).not.toContain('nanuna');
  });
});
