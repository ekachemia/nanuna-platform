import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { ForbiddenException } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, ROLES_KEY } from '../../src/modules/identity/auth/index.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';
import { CloseVisitController } from '../../src/modules/billing/close-visit.controller.js';
import { CloseVisitService } from '../../src/modules/billing/close-visit.service.js';
import { BillingEventPublisher } from '../../src/modules/billing/billing.events.js';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';

// ---------------------------------------------------------------------------
// us_close_visit [layer=be] — authorization (§3, AC-5, D-6).
//
// Two boundaries:
//  (A) Controller WIRING (structural, no DB): close is operator-only
//      (reception_admin/admin), mark-paid admits mother + operators (D-6). The
//      RolesGuard mechanism itself is proven in identity/authz.guard.test.ts.
//  (B) Service-level OWNERSHIP re-check (DB): a mother marking ANOTHER mother's
//      visit paid ⇒ 403, no transition, no event, no audit (§3 IDOR; RLS own-row
//      in 0009 is the data-layer backstop). This is the check the guard cannot do
//      because @Roles admits 'mother' — the service must re-check ownership.
// ---------------------------------------------------------------------------

describe('(A) close-visit controller authz wiring (§3, AC-5, D-6)', () => {
  const reflector = new Reflector();

  it('ac5_controller carries JwtAuthGuard + RolesGuard on the class', () => {
    const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, CloseVisitController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
  });

  it('ac5_close admits ONLY reception_admin/admin (operator-only close)', () => {
    const proto = CloseVisitController.prototype as Record<string, unknown>;
    const roles = reflector.get<string[]>(ROLES_KEY, proto.close as object) ?? [];
    expect([...roles].sort()).toEqual(['admin', 'reception_admin']);
    expect(roles).not.toContain('mother');
    expect(roles).not.toContain('nanuna');
  });

  it('d6_mark-paid admits mother + operators, never nanuna', () => {
    const proto = CloseVisitController.prototype as Record<string, unknown>;
    const roles = reflector.get<string[]>(ROLES_KEY, proto.markPaid as object) ?? [];
    expect([...roles].sort()).toEqual(['admin', 'mother', 'reception_admin']);
    expect(roles).not.toContain('nanuna');
  });
});

describe('(B) mark-paid ownership re-check (§3 IDOR)', () => {
  let sql: postgres.Sql;
  let svc: CloseVisitService;
  let events: BillingEventPublisher;
  let operator: string;

  const createdUserIds = new Set<string>();
  const createdVisitIds = new Set<string>();

  const operatorPrincipal = (id: string): Principal => ({
    userId: id,
    role: 'reception_admin',
    motherId: null,
  });
  const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });

  async function seedUser(tag: string, role: string): Promise<string> {
    const email = `cva_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
    const id = await seedAuthUser(sql, email);
    if (role !== 'mother') {
      await sql`update public.users set role = ${role}::user_role where id = ${id}`;
    }
    createdUserIds.add(id);
    return id;
  }

  async function seedClosedVisit(): Promise<{ visitId: string; motherId: string }> {
    const mother = await seedUser('m', 'mother');
    const rows = await sql`
      insert into public.visits (mother_id, status, opened_by, total_gel, closed_by, closed_at)
      values (${mother}, 'closed'::visit_status, ${operator}, 0, ${operator}, now())
      returning id`;
    const id = rows[0]!.id as string;
    createdVisitIds.add(id);
    return { visitId: id, motherId: mother };
  }

  beforeAll(async () => {
    sql = makeSql(4);
    const db = createDbClient();
    events = new BillingEventPublisher();
    vi.spyOn(events, 'publish').mockImplementation(() => undefined);
    svc = new CloseVisitService(db, events);
    operator = await seedUser('op', 'reception_admin');
  }, 60_000);

  afterAll(async () => {
    const vids = [...createdVisitIds];
    if (vids.length) {
      await sql`delete from public.audit_log where entity='visits' and entity_id in ${sql(vids)}`;
      await sql`delete from public.visits where id in ${sql(vids)}`;
    }
    await deleteAuthUsers(sql, [...createdUserIds]);
    await sql.end();
  }, 60_000);

  it('ac5_mother_cannot_mark_paid_another_mothers_visit (403, no transition/event/audit)', async () => {
    const { visitId } = await seedClosedVisit();
    const attacker = await seedUser('attacker', 'mother');
    vi.mocked(events.publish).mockClear();

    let err: unknown;
    try {
      await svc.markVisitPaid(visitId, motherPrincipal(attacker));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ForbiddenException);

    // visit stays 'closed' (no settle), no event, no audit.
    const rows = await sql`select * from public.visits where id=${visitId}`;
    expect(rows[0]!.status).toBe('closed');
    expect(rows[0]!.settled_at).toBeNull();
    expect(events.publish).not.toHaveBeenCalled();
    const audit = await sql`
      select count(*)::int as n from public.audit_log
      where entity='visits' and entity_id=${visitId} and action='visit.settled'`;
    expect(audit[0]!.n).toBe(0);
  });

  it('ac5_owner_mother_can_mark_paid_her_own_visit (control)', async () => {
    const { visitId, motherId } = await seedClosedVisit();
    const res = await svc.markVisitPaid(visitId, motherPrincipal(motherId));
    expect(res.settled).toBe(true);
    expect(res.visit.settledBy).toBe(motherId);
  });
});
