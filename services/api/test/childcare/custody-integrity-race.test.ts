import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { ensureCustodyTable } from './ensure-custody-table.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ChildcareService } from '../../src/modules/childcare/childcare.service.js';
import { ChildcareEventPublisher } from '../../src/modules/childcare/childcare.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_child_checkin_assign [layer=be] — MANDATORY §M+3.3 custody-integrity golden
// race (tech.md §Test Charter EDGE-2, non-skippable). REAL parallel transactions.
//
// The invariant: at most ONE `in_care` custody row per child, even when the same
// child is checked in many times simultaneously (double-click / two desk sessions).
// The guarantee is the DB partial-UNIQUE index uniq_custody_in_care_per_child (not
// app logic): the concurrent INSERTs collide on the constraint; exactly one commits
// and the losers raise 23505 → mapped to already_in_care (no 500). The service uses
// its OWN Drizzle pool so the N check-ins truly race over separate connections.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ChildcareService;
let events: ChildcareEventPublisher;
let operator: string;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `iirace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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
    values (${motherId}, 'Dup Child', ${isoYearsAgo(3)})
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

async function inCareRowsForChild(childId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.custody_records
    where child_id = ${childId} and status = 'in_care'`;
  return rows[0]!.n as number;
}

async function checkedInAudits(childId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log a
    join public.custody_records cr on cr.id = a.entity_id
    where a.entity='custody_records' and a.action='childcare.custody.checked_in'
      and cr.child_id = ${childId}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(6);
  await ensureCustodyTable(sql);
  const db = createDbClient();
  events = new ChildcareEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new ChildcareService(db, events);
  operator = await seedUser('op', 'reception_admin');
  // Enough capacity so the cap is NOT the constraint — the partial-unique index is.
  for (let i = 0; i < 4; i++) await seedUser(`n${i}`, 'nanuna');
}, 60_000);

afterAll(async () => {
  if (createdChildIds.size) {
    await sql`delete from public.audit_log where entity = 'custody_records' and entity_id in (
      select id from public.custody_records where child_id in ${sql([...createdChildIds])})`;
    await sql`delete from public.custody_records where child_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  if (createdVisitIds.size) {
    await sql`delete from public.visits where id in ${sql([...createdVisitIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('§M+3.3 custody-integrity golden race (EDGE-2, AC-4) — real parallel txns', () => {
  it('race_N concurrent check-ins of the SAME child ⇒ exactly one in_care row, losers already_in_care', async () => {
    const mother = await seedUser('m', 'mother');
    await openVisit(mother);
    const child = await newChild(mother);
    const N = 8;

    // Fire all check-ins for the SAME child SIMULTANEOUSLY.
    const results = await Promise.allSettled(
      Array.from({ length: N }, () => svc.checkin([child], operatorPrincipal(operator))),
    );

    // No caller sees a 500: every call resolves.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const outcomes = results
      .filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.checkin>>> =>
          r.status === 'fulfilled',
      )
      .map((r) => r.value.results[0]!.status);

    const checkedIn = outcomes.filter((s) => s === 'checked_in').length;
    const alreadyInCare = outcomes.filter((s) => s === 'already_in_care').length;

    // EXACTLY ONE genuine check-in; every loser is already_in_care (not a 500).
    expect(checkedIn).toBe(1);
    expect(alreadyInCare).toBe(N - 1);

    // The DB is the authority: exactly ONE in_care row for the child.
    expect(await inCareRowsForChild(child)).toBe(1);
    // Exactly ONE checked_in audit event total (no duplicate-noise, §M+2).
    expect(await checkedInAudits(child)).toBe(1);
  }, 120_000);

  it('race_repeated rounds keep the one-in_care-per-child invariant', async () => {
    for (let round = 0; round < 3; round++) {
      const mother = await seedUser(`mr${round}`, 'mother');
      await openVisit(mother);
      const child = await newChild(mother);
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => svc.checkin([child], operatorPrincipal(operator))),
      );
      expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
      expect(await inCareRowsForChild(child)).toBe(1);
      expect(await checkedInAudits(child)).toBe(1);
    }
  }, 120_000);

  it('race_serial re-check-in after a live in_care returns already_in_care (AC-4)', async () => {
    const mother = await seedUser('ms', 'mother');
    await openVisit(mother);
    const child = await newChild(mother);

    const first = await svc.checkin([child], operatorPrincipal(operator));
    expect(first.results[0]!.status).toBe('checked_in');

    const second = await svc.checkin([child], operatorPrincipal(operator));
    expect(second.results[0]!.status).toBe('already_in_care');

    expect(await inCareRowsForChild(child)).toBe(1);
  }, 60_000);
});
