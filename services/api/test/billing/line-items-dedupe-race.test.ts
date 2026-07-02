import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { LineItemsService } from '../../src/modules/billing/line-items.service.js';

// ---------------------------------------------------------------------------
// us_post_charges [layer=be] — the MANDATORY exactly-once de-dupe golden race
// (tech.md §Test Charter EDGE-2, §M+3.4). REAL parallel transactions, no mocks.
//
// Two (or many) concurrent deliveries of the SAME booking.done / custody.released
// (a redelivery + the original, or a bus fan-out) hit billing at once. The
// invariant: EXACTLY ONE line_items row for that (visit_id, source_ref) exists
// afterward, exactly ONE line_item.posted audit is written, and no caller sees a
// 500 — the loser's INSERT ... ON CONFLICT DO NOTHING no-ops.
//
// The guarantee is the DB partial-unique index line_items_event_dedupe (NOT app
// logic). The service uses its OWN Drizzle pool (DB_POOL_MAX) so the N consumes
// truly race. See writing-concurrency-tests.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: LineItemsService;
let operator: string;

const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `lirace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function openVisit(): Promise<string> {
  const mother = await seedUser('m', 'mother');
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${mother}, 'open', ${operator}, 0) returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  return id;
}

async function rowCount(visitId: string, sourceRef: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.line_items
    where visit_id = ${visitId} and source_ref = ${sourceRef}`;
  return rows[0]!.n as number;
}

async function auditCount(visitId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log a
    join public.line_items l on l.id = a.entity_id
    where a.entity = 'line_items' and a.action = 'line_item.posted' and l.visit_id = ${visitId}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(6);
  const db = createDbClient();
  svc = new LineItemsService(db);
  operator = await seedUser('op', 'reception_admin');
}, 60_000);

afterAll(async () => {
  const vids = [...createdVisitIds];
  if (vids.length) {
    const lis = await sql`select id from public.line_items where visit_id in ${sql(vids)}`;
    const liIds = lis.map((r) => r.id as string);
    if (liIds.length) {
      await sql`delete from public.audit_log where entity = 'line_items' and entity_id in ${sql(liIds)}`;
      await sql`delete from public.line_items where id in ${sql(liIds)}`;
    }
    await sql`delete from public.visits where id in ${sql(vids)}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('§M+3.4 event de-dupe golden race (EDGE-2) — real parallel txns', () => {
  it('race_N concurrent booking.done for one source_ref ⇒ exactly one row, one audit, no 500', async () => {
    const visit = await openVisit();
    const bookingId = crypto.randomUUID();
    const N = 8;

    const results = await Promise.allSettled(
      Array.from({ length: N }, () =>
        svc.consumeBookingDone({
          type: 'scheduling.booking.done',
          visitId: visit,
          bookingId,
          amountGel: 4000,
        }),
      ),
    );

    // no caller sees a 500: every call resolves.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.consumeBookingDone>>> =>
        r.status === 'fulfilled',
    );
    const createdCount = fulfilled.filter((r) => r.value.created).length;

    // EXACTLY ONE genuine create; the rest are no-ops.
    expect(createdCount).toBe(1);
    // the DB is the authority: exactly ONE row, ONE audit.
    expect(await rowCount(visit, bookingId)).toBe(1);
    expect(await auditCount(visit)).toBe(1);
    // total counted exactly once (not N times).
    const total = await sql`select total_gel from public.visits where id = ${visit}`;
    expect(Number(total[0]!.total_gel)).toBe(4000);
  }, 60_000);

  it('race_concurrent custody.released likewise admits exactly one childcare row', async () => {
    const visit = await openVisit();
    const custodyId = crypto.randomUUID();

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        svc.consumeCustodyReleased({
          type: 'childcare.custody.released',
          visitId: visit,
          custodyId,
          billedGel: 1200,
        }),
      ),
    );
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await rowCount(visit, custodyId)).toBe(1);
    expect(await auditCount(visit)).toBe(1);
  }, 60_000);
});
