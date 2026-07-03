import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { CloseVisitService } from '../../src/modules/billing/close-visit.service.js';
import { BillingEventPublisher } from '../../src/modules/billing/billing.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_close_visit [layer=be] — the MANDATORY exactly-once concurrency golden race
// (tech.md §Test Charter EDGE-2 / NFR-2, §M+3.4). REAL parallel transactions,
// no mocks — this is the file close-visit.test.ts references but was missing.
//
// Two shapes, both "one canonical outcome under N simultaneous callers":
//
//  (1) CONCURRENT CLOSE of the same open visit (double-click / two reception
//      sessions). The conditional UPDATE ... WHERE status='open' is the guard:
//      EXACTLY ONE transaction flips open → closed, the total is finalized ONCE,
//      exactly ONE visit.closed audit is written, and billing.visit.closed is
//      emitted EXACTLY ONCE. Every loser resolves to the idempotent no-op
//      (closed:false) — no caller sees a 500 (AC-5/EDGE-2).
//
//  (2) CONCURRENT MARK-PAID of the same closed visit. The conditional
//      UPDATE ... WHERE status='closed' guard means EXACTLY ONE transaction flips
//      closed → settled; billing.visit.settled is emitted EXACTLY ONCE with the
//      visit-derived key visit:<id>:settle (the exactly-once settlement key,
//      §M+3.4 — no double settlement / no duplicate wallet charge downstream);
//      exactly ONE visit.settled audit; losers no-op (settled:false).
//
// The CloseVisitService uses its OWN Drizzle pool (DB_POOL_MAX) so the N calls
// truly race at the DB. See writing-concurrency-tests. Seeded rows cleaned up.
// ---------------------------------------------------------------------------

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

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `cvrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

/** Open a fresh visit for a fresh mother, optionally with one line item. */
async function seedOpenVisit(amountGel?: number): Promise<string> {
  const mother = await seedUser('m', 'mother');
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${mother}, 'open', ${operator}, 0) returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  if (amountGel != null) {
    await sql`
      insert into public.line_items (visit_id, type, description, quantity, amount_gel, created_by)
      values (${id}, 'cafe', 'race item', 1, ${amountGel}, ${operator})`;
  }
  return id;
}

/** Close the visit via the service so it is a genuine closed row for the settle race. */
async function closeViaSvc(visitId: string): Promise<void> {
  await svc.closeVisit(visitId, operatorPrincipal(operator));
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
  sql = makeSql(6);
  const db = createDbClient();
  events = new BillingEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new CloseVisitService(db, events);
  operator = await seedUser('op', 'reception_admin');
}, 60_000);

afterAll(async () => {
  const vids = [...createdVisitIds];
  if (vids.length) {
    await sql`delete from public.audit_log where entity = 'visits' and entity_id in ${sql(vids)}`;
    await sql`delete from public.line_items where visit_id in ${sql(vids)}`;
    await sql`delete from public.visits where id in ${sql(vids)}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('EDGE-2 / NFR-2 — concurrent CLOSE golden race (real parallel txns)', () => {
  it('race_N_concurrent_close_transitions_and_emits_exactly_once', async () => {
    const visitId = await seedOpenVisit(1750);
    vi.mocked(events.publish).mockClear();
    const N = 8;

    const results = await Promise.allSettled(
      Array.from({ length: N }, () => svc.closeVisit(visitId, operatorPrincipal(operator))),
    );

    // No caller sees a 500 — every concurrent close resolves.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.closeVisit>>> =>
        r.status === 'fulfilled',
    );
    // EXACTLY ONE genuine close (closed:true); every other is the no-op (closed:false).
    expect(fulfilled.filter((r) => r.value.closed).length).toBe(1);
    expect(fulfilled.filter((r) => !r.value.closed).length).toBe(N - 1);

    // The DB is the authority: visit closed, total finalized ONCE (not N times).
    const row = await visitRow(visitId);
    expect(row.status).toBe('closed');
    expect(Number(row.total_gel)).toBe(1750);

    // Exactly one visit.closed audit and exactly one billing.visit.closed event.
    expect(await auditCount(visitId, 'visit.closed')).toBe(1);
    expect(events.publish).toHaveBeenCalledTimes(1);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'billing.visit.closed',
        visitId,
        totalGel: 1750,
        idempotencyKey: `visit:${visitId}:close`,
      }),
    );
  }, 60_000);
});

describe('EDGE-2 / §M+3.4 / NFR-2 — concurrent MARK-PAID golden race (real parallel txns)', () => {
  it('race_N_concurrent_mark_paid_settles_and_emits_exactly_once', async () => {
    const visitId = await seedOpenVisit(2400);
    await closeViaSvc(visitId); // genuine closed row
    vi.mocked(events.publish).mockClear();
    const N = 8;

    const results = await Promise.allSettled(
      Array.from({ length: N }, () => svc.markVisitPaid(visitId, operatorPrincipal(operator))),
    );

    // No caller sees a 500.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.markVisitPaid>>> =>
        r.status === 'fulfilled',
    );
    // EXACTLY ONE genuine settle; the rest no-op.
    expect(fulfilled.filter((r) => r.value.settled).length).toBe(1);
    expect(fulfilled.filter((r) => !r.value.settled).length).toBe(N - 1);

    // DB authority: settled once, desk payment recorded.
    const row = await visitRow(visitId);
    expect(row.status).toBe('settled');
    expect(row.payment_method).toBe('desk');
    expect(row.settled_by).toBe(operator);

    // Exactly one visit.settled audit; billing.visit.settled emitted EXACTLY once
    // with the visit-derived exactly-once key (no double settlement, §M+3.4).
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
  }, 60_000);
});
