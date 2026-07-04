import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { JwtAuthGuard, RolesGuard, ROLES_KEY } from '../../src/modules/identity/auth/index.js';
import { VoidLineItemController } from '../../src/modules/billing/void-line-item.controller.js';

// ---------------------------------------------------------------------------
// us_void_line_item [layer=be] — authorization wiring (§3, AC-5).
//
// Gap-fill (verify engine): the service-level tests in void-line-item.test.ts
// prove the void BEHAVIOUR (idempotency, pre-settlement gate, audit, total
// recompute) but exercise the LineItemsService directly — they never traverse
// the controller's role guard. AC-5's "only an authorized operator may void"
// clause is a controller-guard concern: a mother / nanuna must be rejected 403
// with NO write. This is a STRUCTURAL check of the guard wiring (the RolesGuard
// enforcement mechanism itself is proven in identity/authz.guard.test.ts), the
// same pattern close-visit-authz.test.ts uses. No DB needed.
// ---------------------------------------------------------------------------

describe('void-line-item controller authz wiring (§3, AC-5)', () => {
  const reflector = new Reflector();

  it('ac5_controller carries JwtAuthGuard + RolesGuard on the class', () => {
    const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, VoidLineItemController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
  });

  it('ac5_void admits ONLY reception_admin/admin (operator-only void); mother/nanuna forbidden', () => {
    const proto = VoidLineItemController.prototype as Record<string, unknown>;
    const roles = reflector.get<string[]>(ROLES_KEY, proto.void as object) ?? [];
    expect([...roles].sort()).toEqual(['admin', 'reception_admin']);
    // a mother voiding her own charge, or a nanuna, is rejected before any write (§3, AC-5).
    expect(roles).not.toContain('mother');
    expect(roles).not.toContain('nanuna');
  });
});
