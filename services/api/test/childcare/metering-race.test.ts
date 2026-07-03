import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { ensureCustodyTable } from './ensure-custody-table.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ChildcareMeteringService } from '../../src/modules/childcare/childcare-metering.service.js';
import { LineItemsService } from '../../src/modules/billing/line-items.service.js';
import type { CustodyReleasedEvent } from '../../src/modules/childcare/dto/release.dto.js';

// ---------------------------------------------------------------------------
// us_childcare_metering [layer=be] — the MANDATORY §M+3.4 exactly-once metering
// golden race (tech.md §Test Charter EDGE-1, non-skippable). REAL parallel
// transactions, NO mocks.
//
// The released event fires N times for the SAME custody record (release + retries
// or a bus fan-out) simultaneously. The money invariant: metered_minutes is
// computed EXACTLY ONCE and EXACTLY ONE childcare line item exists — no double
// charge, exactly one money audit. Enforced at two DB layers (both non-negotiable):
//   - childcare: the guarded UPDATE `WHERE metered_minutes IS NULL` — one winner;
//   - billing:  the partial-unique index line_items_event_dedupe — one line item.
//
// The service uses its OWN Drizzle pool (DB_POOL_MAX) so the N meters truly race
// over separate connections. See writing-concurrency-tests.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ChildcareMeteringService;
let operator: string;
let nanuna: string;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdCustodyIds = new Set<string>();

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `mtrrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

const isoYearsAgo = (years: number): string => {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
};

async function newChild(motherId: string): Promise<string> {
  const rows = await sql`
    insert into public.children (mother_id, name, date_of_birth)
    values (${motherId}, 'Race Meter Child', ${isoYearsAgo(3)})
    returning id`;
  const id = rows[0]!.id as string;
  createdChildIds.add(id);
  return id;
}

async function openVisit(motherId: string): Promise<string> {
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${motherId}, 'open', ${operator}, 0)
    returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  return id;
}

async function seedReleased(
  childId: string,
  motherId: string,
  visitId: string,
  minutes: number,
): Promise<string> {
  const rows = await sql`
    insert into public.custody_records
      (child_id, mother_id, visit_id, nanuna_id, status, check_in_at, check_out_at)
    values
      (${childId}, ${motherId}, ${visitId}, ${nanuna}, 'released',
       now() - (${minutes}::text || ' minutes')::interval, now())
    returning id`;
  const id = rows[0]!.id as string;
  createdCustodyIds.add(id);
  return id;
}

function event(custodyId: string, childId: string, visitId: string): CustodyReleasedEvent {
  return {
    type: 'childcare.custody.released',
    custodyId,
    childId,
    motherId: 'unused',
    visitId,
    checkInAt: new Date().toISOString(),
    checkOutAt: new Date().toISOString(),
    releasedBy: operator,
  };
}

async function childcareRowCount(visitId: string, custodyId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.line_items
    where visit_id = ${visitId} and source_ref = ${custodyId} and type = 'childcare'`;
  return rows[0]!.n as number;
}

async function meteredAuditCount(custodyId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId} and action = 'childcare.metered'`;
  return rows[0]!.n as number;
}

async function lineItemAuditCount(visitId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log a
    join public.line_items l on l.id = a.entity_id
    where a.entity = 'line_items' and a.action = 'line_item.posted' and l.visit_id = ${visitId}`;
  return rows[0]!.n as number;
}

async function visitTotal(visitId: string): Promise<number> {
  const rows = await sql`select total_gel from public.visits where id = ${visitId}`;
  return Number(rows[0]!.total_gel);
}

beforeAll(async () => {
  sql = makeSql(6);
  await ensureCustodyTable(sql);
  const db = createDbClient();
  svc = new ChildcareMeteringService(db, new LineItemsService(db));
  operator = await seedUser('op', 'reception_admin');
  nanuna = await seedUser('n', 'nanuna');
}, 60_000);

afterAll(async () => {
  if (createdVisitIds.size) {
    const lis = await sql`select id from public.line_items where visit_id in ${sql([...createdVisitIds])}`;
    const liIds = lis.map((r) => r.id as string);
    if (liIds.length) {
      await sql`delete from public.audit_log where entity = 'line_items' and entity_id in ${sql(liIds)}`;
      await sql`delete from public.line_items where id in ${sql(liIds)}`;
    }
  }
  if (createdCustodyIds.size) {
    await sql`delete from public.audit_log where entity = 'custody_records' and entity_id in ${sql([...createdCustodyIds])}`;
    await sql`delete from public.custody_records where id in ${sql([...createdCustodyIds])}`;
  }
  if (createdChildIds.size) {
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  if (createdVisitIds.size) {
    await sql`delete from public.visits where id in ${sql([...createdVisitIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('§M+3.4 exactly-once metering golden race (EDGE-1) — real parallel txns', () => {
  it('edge1_N_concurrent_meters_of_same_record_charge_exactly_once', async () => {
    const mother = await seedUser('m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custody = await seedReleased(child, mother, visit, 90); // 90 min → ₾30 = 3000 tetri
    const N = 8;

    // Fire N metering attempts for the SAME record SIMULTANEOUSLY over separate
    // connections (the service pool). release + retries / bus fan-out.
    const results = await Promise.allSettled(
      Array.from({ length: N }, () => svc.meterReleased(event(custody, child, visit))),
    );

    // No caller sees a 500: every attempt resolves.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const outcomes = results
      .filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.meterReleased>>> =>
          r.status === 'fulfilled',
      )
      .map((r) => r.value.status);
    const metered = outcomes.filter((s) => s === 'metered').length;
    const alreadyMetered = outcomes.filter((s) => s === 'already_metered').length;

    // EXACTLY ONE genuine meter; every loser is a neutral already_metered no-op.
    expect(metered).toBe(1);
    expect(alreadyMetered).toBe(N - 1);

    // The DB is the authority: exactly ONE childcare line item, ONE money audit on
    // both the metered UPDATE and the posted line item; the total counted once.
    expect(await childcareRowCount(visit, custody)).toBe(1);
    expect(await meteredAuditCount(custody)).toBe(1);
    expect(await lineItemAuditCount(visit)).toBe(1);
    expect(await visitTotal(visit)).toBe(3000);
  }, 120_000);

  it('edge1_repeated_rounds_keep_one_charge_per_custody_record', async () => {
    for (let round = 0; round < 3; round++) {
      const mother = await seedUser(`mr${round}`, 'mother');
      const visit = await openVisit(mother);
      const child = await newChild(mother);
      const custody = await seedReleased(child, mother, visit, 60); // ₾20 = 2000 tetri

      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => svc.meterReleased(event(custody, child, visit))),
      );
      expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
      expect(await childcareRowCount(visit, custody)).toBe(1);
      expect(await meteredAuditCount(custody)).toBe(1);
      expect(await lineItemAuditCount(visit)).toBe(1);
      expect(await visitTotal(visit)).toBe(2000);
    }
  }, 120_000);
});
