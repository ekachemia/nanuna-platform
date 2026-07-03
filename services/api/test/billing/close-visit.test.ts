import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { ConflictException } from '@nestjs/common';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { CloseVisitService } from '../../src/modules/billing/close-visit.service.js';
import { BillingEventPublisher } from '../../src/modules/billing/billing.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_close_visit [layer=be] — close the visit & finalize the tab; desk mark-paid,
// against the LIVE dev DB. Real auth.users rows so FKs hold; visits/line_items/
// custody_records seeded via SQL; CloseVisitService driven directly. Rules:
//   AC-1  close finalizes total = SUM(non-voided) → status='closed', closed_at/by,
//         audit visit.closed (before/after), event billing.visit.closed once;
//   AC-2  mark-paid (mother-own + operator) → status='settled', payment_method
//         ='desk', settled_by, settled_at, audit visit.settled, event once;
//   AC-3  close BLOCKED while a child is in_care ⇒ 409 children_in_care naming the
//         children; visit stays 'open'; no total; no event; NO audit (the §10 gate);
//   AC-4  a visit with no non-voided line items closes to total 0;
//   AC-5  operator-only close is covered in close-visit-authz.test.ts; idempotent
//         re-close / re-mark here (EDGE-5/EDGE-6); settle-before-close (EDGE-7);
//   EDGE-3 voided items excluded from the total.
// The mandatory concurrency race is in close-visit-race.test.ts. All seeded rows
// are cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: CloseVisitService;
let events: BillingEventPublisher;
let operator: string; // reception_admin
let nanuna: string;

const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdChildIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});
const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `cv_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

/** Open a visit for a fresh mother; returns { visitId, motherId }. */
async function seedVisit(
  status: 'open' | 'closed' | 'settled' = 'open',
): Promise<{ visitId: string; motherId: string }> {
  const mother = await seedUser('m', 'mother');
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel${status === 'closed' || status === 'settled' ? sql`, closed_by, closed_at` : sql``})
    values (${mother}, ${status}::visit_status, ${operator}, 0${status === 'closed' || status === 'settled' ? sql`, ${operator}, now()` : sql``})
    returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  return { visitId: id, motherId: mother };
}

async function addLineItem(
  visitId: string,
  amountGel: number,
  opts: { voided?: boolean; type?: 'cafe' | 'retail' } = {},
): Promise<void> {
  // A voided row must carry void_reason + voided_by (live DB check constraint
  // line_items_void_reason_ck, added by the sibling us_void_line_item migration:
  // CHECK (voided_at IS NULL OR void_reason IS NOT NULL)). Seed valid void data.
  await sql`
    insert into public.line_items (visit_id, type, description, quantity, amount_gel, voided_at, void_reason, voided_by, created_by)
    values (${visitId}, ${opts.type ?? 'cafe'}, 'test item', 1, ${amountGel},
            ${opts.voided ? sql`now()` : null},
            ${opts.voided ? 'test void' : null},
            ${opts.voided ? operator : null},
            ${operator})`;
}

async function seedInCareChild(visitId: string, motherId: string, name: string): Promise<string> {
  const cr = await sql`
    insert into public.children (mother_id, name, date_of_birth)
    values (${motherId}, ${name}, '2021-01-01') returning id`;
  const childId = cr[0]!.id as string;
  createdChildIds.add(childId);
  await sql`
    insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
    values (${childId}, ${motherId}, ${visitId}, ${nanuna}, 'in_care')`;
  return childId;
}

async function visitRow(id: string) {
  const rows = await sql`select * from public.visits where id = ${id}`;
  return rows[0]!;
}

async function auditCount(visitId: string, action: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'visits' and entity_id = ${visitId} and action = ${action}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(4);
  const db = createDbClient();
  events = new BillingEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new CloseVisitService(db, events);
  operator = await seedUser('op', 'reception_admin');
  nanuna = await seedUser('nn', 'nanuna');
}, 60_000);

afterAll(async () => {
  const vids = [...createdVisitIds];
  if (vids.length) {
    await sql`delete from public.audit_log where entity = 'visits' and entity_id in ${sql(vids)}`;
    await sql`delete from public.custody_records where visit_id in ${sql(vids)}`;
    await sql`delete from public.line_items where visit_id in ${sql(vids)}`;
    await sql`delete from public.visits where id in ${sql(vids)}`;
  }
  if (createdChildIds.size) {
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('AC-1 — close finalizes the VAT-inclusive total from non-voided line items', () => {
  it('ac1_close_recomputes_total_transitions_audits_emits', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 500);
    await addLineItem(visitId, 1250);
    vi.mocked(events.publish).mockClear();

    const res = await svc.closeVisit(visitId, operatorPrincipal(operator));

    // total = sum of non-voided (tetri), status='closed', closed_at/by set.
    expect(res.closed).toBe(true);
    expect(res.totalGel).toBe(1750);
    expect(res.visit.status).toBe('closed');
    expect(res.visit.closedBy).toBe(operator);
    expect(res.visit.closedAt).not.toBeNull();

    const row = await visitRow(visitId);
    expect(Number(row.total_gel)).toBe(1750);
    expect(row.status).toBe('closed');

    // exactly one visit.closed audit (before open / after closed).
    expect(await auditCount(visitId, 'visit.closed')).toBe(1);

    // billing.visit.closed emitted exactly once, visit-derived key.
    expect(events.publish).toHaveBeenCalledTimes(1);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'billing.visit.closed',
        visitId,
        totalGel: 1750,
        idempotencyKey: `visit:${visitId}:close`,
      }),
    );
  });

  it('ac1_voided_items_excluded_from_total (EDGE-3)', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 500); // non-voided
    await addLineItem(visitId, 900, { voided: true }); // voided → excluded

    const res = await svc.closeVisit(visitId, operatorPrincipal(operator));
    expect(res.totalGel).toBe(500);
    expect(Number((await visitRow(visitId)).total_gel)).toBe(500);
  });
});

describe('AC-4 — a visit with no line items closes to a zero total', () => {
  it('ac4_zero_total_close', async () => {
    const { visitId } = await seedVisit('open');
    vi.mocked(events.publish).mockClear();

    const res = await svc.closeVisit(visitId, operatorPrincipal(operator));
    expect(res.closed).toBe(true);
    expect(res.totalGel).toBe(0);
    expect((await visitRow(visitId)).status).toBe('closed');
    expect(await auditCount(visitId, 'visit.closed')).toBe(1);

    // the audit after-state records the zero total.
    const rows = await sql`
      select after from public.audit_log
      where entity='visits' and entity_id=${visitId} and action='visit.closed'`;
    expect(Number((rows[0]!.after as { totalGel: number }).totalGel)).toBe(0);
  });
});

describe('AC-3 — close is blocked while any child is still in care (§10 safety gate)', () => {
  it('ac3_close_blocked_while_child_in_care', async () => {
    const { visitId, motherId } = await seedVisit('open');
    await addLineItem(visitId, 800);
    await seedInCareChild(visitId, motherId, 'Nia');
    await seedInCareChild(visitId, motherId, 'Luka');
    vi.mocked(events.publish).mockClear();

    // reject 409 children_in_care, naming the children still in care.
    let err: unknown;
    try {
      await svc.closeVisit(visitId, operatorPrincipal(operator));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConflictException);
    const body = (err as ConflictException).getResponse() as {
      error: string;
      children: Array<{ name: string }>;
    };
    expect(body.error).toBe('children_in_care');
    expect(body.children.map((c) => c.name).sort()).toEqual(['Luka', 'Nia']);

    // visit stays 'open', no total finalized (still 0/pre-close), no event, NO audit.
    const row = await visitRow(visitId);
    expect(row.status).toBe('open');
    expect(row.closed_at).toBeNull();
    expect(events.publish).not.toHaveBeenCalled();
    expect(await auditCount(visitId, 'visit.closed')).toBe(0);
  });

  it('ac3_close_succeeds_once_all_children_released', async () => {
    const { visitId, motherId } = await seedVisit('open');
    await seedInCareChild(visitId, motherId, 'Mari');
    // release the child (childcare's act; simulated here) — gate now clears.
    await sql`update public.custody_records set status='released', check_out_at=now() where visit_id=${visitId}`;

    const res = await svc.closeVisit(visitId, operatorPrincipal(operator));
    expect(res.closed).toBe(true);
    expect((await visitRow(visitId)).status).toBe('closed');
  });
});

describe('AC-2 — mark-paid records the desk settlement (closed → settled)', () => {
  it('ac2_mark_paid_by_operator_transitions_audits_emits', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 1000);
    await svc.closeVisit(visitId, operatorPrincipal(operator));
    vi.mocked(events.publish).mockClear();

    const res = await svc.markVisitPaid(visitId, operatorPrincipal(operator));
    expect(res.settled).toBe(true);
    expect(res.visit.status).toBe('settled');
    expect(res.visit.paymentMethod).toBe('desk');
    expect(res.visit.settledBy).toBe(operator);
    expect(res.visit.settledAt).not.toBeNull();

    expect(await auditCount(visitId, 'visit.settled')).toBe(1);
    expect(events.publish).toHaveBeenCalledTimes(1);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'billing.visit.settled',
        visitId,
        paymentMethod: 'desk',
        idempotencyKey: `visit:${visitId}:settle`,
      }),
    );
  });

  it('ac2_mark_paid_by_mother_on_her_own_visit records settled_by = mother', async () => {
    const { visitId, motherId } = await seedVisit('open');
    await svc.closeVisit(visitId, operatorPrincipal(operator));

    const res = await svc.markVisitPaid(visitId, motherPrincipal(motherId));
    expect(res.settled).toBe(true);
    expect(res.visit.status).toBe('settled');
    expect(res.visit.settledBy).toBe(motherId); // whoever marked it — the mother
    expect(res.visit.paymentMethod).toBe('desk');
  });
});

describe('AC-5 / EDGE-5 / EDGE-6 / EDGE-7 — idempotency & lifecycle order', () => {
  it('ac5_reclose_on_closed_visit_is_noop (EDGE-5)', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 700);
    await svc.closeVisit(visitId, operatorPrincipal(operator));
    vi.mocked(events.publish).mockClear();

    const res = await svc.closeVisit(visitId, operatorPrincipal(operator));
    expect(res.closed).toBe(false); // no-op
    expect(res.visit.status).toBe('closed');
    expect(events.publish).not.toHaveBeenCalled(); // no second event
    expect(await auditCount(visitId, 'visit.closed')).toBe(1); // no duplicate audit
    expect(Number((await visitRow(visitId)).total_gel)).toBe(700); // no re-sum
  });

  it('ac5_remark_on_settled_visit_is_noop (EDGE-6)', async () => {
    const { visitId } = await seedVisit('open');
    await svc.closeVisit(visitId, operatorPrincipal(operator));
    await svc.markVisitPaid(visitId, operatorPrincipal(operator));
    const first = await visitRow(visitId);
    vi.mocked(events.publish).mockClear();

    const res = await svc.markVisitPaid(visitId, operatorPrincipal(operator));
    expect(res.settled).toBe(false); // no-op
    const after = await visitRow(visitId);
    expect(after.settled_by).toBe(first.settled_by); // unchanged
    expect(after.settled_at).toEqual(first.settled_at); // unchanged
    expect(events.publish).not.toHaveBeenCalled();
    expect(await auditCount(visitId, 'visit.settled')).toBe(1);
  });

  it('ac5_settle_before_close_rejected (EDGE-7)', async () => {
    const { visitId } = await seedVisit('open');
    vi.mocked(events.publish).mockClear();

    let err: unknown;
    try {
      await svc.markVisitPaid(visitId, operatorPrincipal(operator));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({ error: 'visit_not_closed' });

    // no transition, no event, no audit.
    expect((await visitRow(visitId)).status).toBe('open');
    expect(events.publish).not.toHaveBeenCalled();
    expect(await auditCount(visitId, 'visit.settled')).toBe(0);
  });
});
