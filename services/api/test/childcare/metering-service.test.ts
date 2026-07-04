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
// us_childcare_metering [layer=be] — the metering handler over the REAL DB
// (tech.md §Test Charter happy path + EDGE-4 + AC-4). It computes metered_minutes
// once from the authoritative check_in_at/check_out_at, sets billed_gel from the
// default rate, posts ONE childcare line item on the open visit, recomputes the
// visit total, and writes the money audit — all off a childcare.custody.released
// event that only names WHICH custody record to meter.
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
  const email = `mtr_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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

async function newChild(motherId: string, name = 'Meter Child'): Promise<string> {
  const rows = await sql`
    insert into public.children (mother_id, name, date_of_birth)
    values (${motherId}, ${name}, ${isoYearsAgo(3)})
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

/** Seed a RELEASED custody record with the given elapsed minutes, metered NULL. */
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

/** Seed a released record with an explicitly bad (null / inverted) check_out_at. */
async function seedReleasedBadTimestamps(
  childId: string,
  motherId: string,
  visitId: string,
  kind: 'null_checkout' | 'inverted',
): Promise<string> {
  const checkout =
    kind === 'null_checkout'
      ? sql`null`
      : sql`now() - interval '60 minutes'`; // check_out BEFORE check_in
  const rows = await sql`
    insert into public.custody_records
      (child_id, mother_id, visit_id, nanuna_id, status, check_in_at, check_out_at)
    values
      (${childId}, ${motherId}, ${visitId}, ${nanuna}, 'released', now(), ${checkout})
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

async function meteredRow(custodyId: string): Promise<{ minutes: number | null; billed: string | null }> {
  const rows = await sql`
    select metered_minutes, billed_gel from public.custody_records where id = ${custodyId}`;
  return { minutes: rows[0]!.metered_minutes as number | null, billed: rows[0]!.billed_gel as string | null };
}

async function childcareLineItems(visitId: string, custodyId: string) {
  return sql`
    select id, type, source_ref, amount_gel, description
    from public.line_items
    where visit_id = ${visitId} and source_ref = ${custodyId} and type = 'childcare'`;
}

async function visitTotal(visitId: string): Promise<number> {
  const rows = await sql`select total_gel from public.visits where id = ${visitId}`;
  return Number(rows[0]!.total_gel);
}

async function auditCount(custodyId: string, action: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId} and action = ${action}`;
  return rows[0]!.n as number;
}

async function lineItemAuditCount(visitId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log a
    join public.line_items l on l.id = a.entity_id
    where a.entity = 'line_items' and a.action = 'line_item.posted' and l.visit_id = ${visitId}`;
  return rows[0]!.n as number;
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

describe('happy path — metered once, charge posted, total recomputed (AC-1/2/3)', () => {
  it('ac1_ac3_45min_stay_meters_60min_posts_one_2000_tetri_line_item_and_audits', async () => {
    const mother = await seedUser('m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother, 'Nino');
    const custody = await seedReleased(child, mother, visit, 45); // 45 min → 60 metered

    const result = await svc.meterReleased(event(custody, child, visit));
    expect(result.status).toBe('metered');

    // AC-1: metered_minutes computed once (45→60); billed_gel = ₾20 at default rate.
    const row = await meteredRow(custody);
    expect(row.minutes).toBe(60);
    expect(Number(row.billed)).toBe(20); // ₾20.00 stored as numeric(10,2)

    // AC-3: exactly one childcare line item, amount in tetri, with source_ref=custody.
    const items = await childcareLineItems(visit, custody);
    expect(items).toHaveLength(1);
    expect(items[0]!.type).toBe('childcare');
    expect(Number(items[0]!.amount_gel)).toBe(2000); // tetri
    expect(items[0]!.source_ref).toBe(custody);
    expect(String(items[0]!.description)).toContain('Nino');

    // total recomputed to the childcare charge; money audit written.
    expect(await visitTotal(visit)).toBe(2000);
    expect(await auditCount(custody, 'childcare.metered')).toBe(1);
    expect(await lineItemAuditCount(visit)).toBe(1);
  }, 60_000);

  it('ac2_edge3_exactly_60min_bills_60min_bucket_2000_tetri', async () => {
    const mother = await seedUser('m60', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custody = await seedReleased(child, mother, visit, 60);

    await svc.meterReleased(event(custody, child, visit));
    const row = await meteredRow(custody);
    expect(row.minutes).toBe(60);
    const items = await childcareLineItems(visit, custody);
    expect(Number(items[0]!.amount_gel)).toBe(2000);
  }, 60_000);

  it('edge2_12min_stay_bills_the_30min_minimum_1000_tetri', async () => {
    const mother = await seedUser('m12', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custody = await seedReleased(child, mother, visit, 12);

    await svc.meterReleased(event(custody, child, visit));
    const row = await meteredRow(custody);
    expect(row.minutes).toBe(30);
    const items = await childcareLineItems(visit, custody);
    expect(Number(items[0]!.amount_gel)).toBe(1000);
  }, 60_000);
});

describe('AC-1 idempotency — re-running metering is a no-op', () => {
  it('ac1_second_meter_call_does_not_recompute_or_re_bill', async () => {
    const mother = await seedUser('midem', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custody = await seedReleased(child, mother, visit, 90); // 90 → ₾30

    const first = await svc.meterReleased(event(custody, child, visit));
    expect(first.status).toBe('metered');
    const second = await svc.meterReleased(event(custody, child, visit));
    expect(second.status).toBe('already_metered');

    // exactly one line item, one metered value, total counted once.
    const items = await childcareLineItems(visit, custody);
    expect(items).toHaveLength(1);
    expect(Number(items[0]!.amount_gel)).toBe(3000);
    expect(await visitTotal(visit)).toBe(3000);
    expect(await auditCount(custody, 'childcare.metered')).toBe(1);
    expect(await lineItemAuditCount(visit)).toBe(1);
  }, 60_000);
});

describe('AC-4 — each child meters and bills independently', () => {
  it('ac4_two_children_of_one_mother_produce_two_child_hours', async () => {
    const mother = await seedUser('m2kids', 'mother');
    const visit = await openVisit(mother);
    const childA = await newChild(mother, 'Ana');
    const childB = await newChild(mother, 'Beka');
    const custodyA = await seedReleased(childA, mother, visit, 60); // ₾20
    const custodyB = await seedReleased(childB, mother, visit, 60); // ₾20

    await svc.meterReleased(event(custodyA, childA, visit));
    await svc.meterReleased(event(custodyB, childB, visit));

    const itemsA = await childcareLineItems(visit, custodyA);
    const itemsB = await childcareLineItems(visit, custodyB);
    expect(itemsA).toHaveLength(1);
    expect(itemsB).toHaveLength(1);
    // two child-hours = ₾40 on the one visit.
    expect(await visitTotal(visit)).toBe(4000);
  }, 60_000);
});

describe('EDGE-4 — missing / non-monotonic timestamps produce NO charge', () => {
  it('edge4_null_checkout_skips_with_audit_and_no_line_item', async () => {
    const mother = await seedUser('mnull', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custody = await seedReleasedBadTimestamps(child, mother, visit, 'null_checkout');

    const result = await svc.meterReleased(event(custody, child, visit));
    expect(result.status).toBe('skipped');

    const row = await meteredRow(custody);
    expect(row.minutes).toBeNull();
    expect(row.billed).toBeNull();
    expect(await childcareLineItems(visit, custody)).toHaveLength(0);
    expect(await visitTotal(visit)).toBe(0);
    expect(await auditCount(custody, 'childcare.metering_skipped')).toBe(1);
    expect(await auditCount(custody, 'childcare.metered')).toBe(0);
  }, 60_000);

  it('edge4_checkout_before_checkin_skips_with_audit_and_no_line_item', async () => {
    const mother = await seedUser('minv', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custody = await seedReleasedBadTimestamps(child, mother, visit, 'inverted');

    const result = await svc.meterReleased(event(custody, child, visit));
    expect(result.status).toBe('skipped');
    expect(await childcareLineItems(visit, custody)).toHaveLength(0);
    expect(await auditCount(custody, 'childcare.metering_skipped')).toBe(1);
  }, 60_000);
});
