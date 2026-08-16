import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { NotificationsController } from '../../src/modules/notifications/notifications.controller.js';
import { JwtAuthGuard, RolesGuard } from '../../src/modules/identity/auth/index.js';
import { ROLES_KEY } from '../../src/modules/identity/auth/decorators.js';

/**
 * GET /v1/notifications/:id returns the recipient's email address and mother_id.
 * It shipped with NO guard at all, so anyone holding an id could read it.
 *
 * These tests pin two things that must both stay true:
 *   1. the read is staff-only, and
 *   2. the webhook stays UNGUARDED — its auth boundary is the HMAC signature,
 *      because the caller is Supabase, not a person with a session. Guarding the
 *      whole controller would silently break email recording.
 */

const reflector = new Reflector();

function guardsOn(handlerName: 'getById' | 'authWebhook'): unknown[] {
  const handler = NotificationsController.prototype[handlerName];
  return Reflect.getMetadata('__guards__', handler) ?? [];
}

function rolesOn(handlerName: 'getById' | 'authWebhook'): string[] | undefined {
  return reflector.get<string[] | undefined>(
    ROLES_KEY,
    NotificationsController.prototype[handlerName],
  );
}

describe('GET /v1/notifications/:id', () => {
  it('requires a verified session and a staff role', () => {
    const guards = guardsOn('getById');
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
  });

  it('is restricted to reception_admin and admin — never a mother', () => {
    const roles = rolesOn('getById');
    expect(roles).toEqual(['reception_admin', 'admin']);
    expect(roles).not.toContain('mother');
    expect(roles).not.toContain('nanuna');
  });
});

describe('POST /v1/notifications/auth-webhook', () => {
  it('stays unguarded — it authenticates by HMAC signature, not by session', () => {
    expect(guardsOn('authWebhook')).toHaveLength(0);
    expect(rolesOn('authWebhook')).toBeUndefined();
  });
});

describe('the controller as a whole', () => {
  it('carries no class-level guard, so the webhook cannot be broken by one', () => {
    const classGuards = Reflect.getMetadata('__guards__', NotificationsController) ?? [];
    expect(classGuards).toHaveLength(0);
  });
});
