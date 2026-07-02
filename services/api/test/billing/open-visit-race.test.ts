import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { BillingService } from '../../src/modules/billing/billing.service.js';
import { BillingEventPublisher } from '../../src/modules/billing/billing.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_open_visit [layer=be] — the MANDATORY §M+3.2 single-open-visit golden race
// (tech.md §Test Charter, EDGE-1, AC-3). REAL parallel transactions, no mocks.
//
// Two (or many) reception sessions — or a double-click — submit "open visit" for
// the SAME mother simultaneously. The invariant: EXACTLY ONE `open` VISITS row
// exists afterward; every loser resolves to that SAME row (created:false), no
// caller sees a 500, and exactly ONE `visit.opened` audit event is written total.
//
// The guarantee is the DB partial-unique index visits_one_open_per_mother (not
// app logic): the concurrent INSERT ... ON CONFLICT DO NOTHING makes all but one
// insert return zero rows; each loser then reads back the committed winner.
// The service uses its OWN Drizzle pool (DB_POOL_MAX) so the N opens truly race.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: BillingService;
let events: BillingEventPublisher;
let operator: string; // reception_admin

const createdMotherIds = new Set<string>();
const createdUserIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `vrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function newMother(): Promise<string> {
  const id = await seedUser('m', 'mother');
  createdMotherIds.add(id);
  return id;
}

async function openRowCount(motherId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.visits where mother_id = ${motherId} and status = 'open'`;
  return rows[0]!.n as number;
}

async function auditCount(motherId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log a
    join public.visits v on v.id = a.entity_id
    where a.entity = 'visits' and a.action = 'visit.opened' and v.mother_id = ${motherId}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  // several concurrent connections so the parallel opens actually contend.
  sql = makeSql(6);
  const db = createDbClient();
  events = new BillingEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new BillingService(db, events);
  operator = await seedUser('op', 'reception_admin');
}, 60_000);

afterAll(async () => {
  if (createdMotherIds.size) {
    const motherIds = [...createdMotherIds];
    const vids = await sql`select id from public.visits where mother_id in ${sql(motherIds)}`;
    const ids = vids.map((r) => r.id as string);
    if (ids.length) {
      await sql`delete from public.audit_log where entity = 'visits' and entity_id in ${sql(ids)}`;
      await sql`delete from public.visits where id in ${sql(ids)}`;
    }
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('§M+3.2 single-open-visit golden race (EDGE-1, AC-3) — real parallel txns', () => {
  it('race_N concurrent opens for one mother ⇒ exactly one open row, one audit, no 500', async () => {
    const mother = await newMother();
    const N = 8;

    // Fire all opens SIMULTANEOUSLY (fan out, then await) — not a serial loop.
    const results = await Promise.allSettled(
      Array.from({ length: N }, () => svc.openVisit(mother, operatorPrincipal(operator))),
    );

    // No caller sees a 500: every call resolves (AC-3).
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected).toHaveLength(0);

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.openVisit>>> =>
        r.status === 'fulfilled',
    );
    const createdCount = fulfilled.filter((r) => r.value.created).length;

    // EXACTLY ONE genuine create; the rest are reuses.
    expect(createdCount).toBe(1);

    // Every result points at the SAME single open visit id.
    const ids = new Set(fulfilled.map((r) => r.value.visit.id));
    expect(ids.size).toBe(1);

    // The DB is the authority: exactly ONE open row for the mother.
    expect(await openRowCount(mother)).toBe(1);

    // Exactly ONE visit.opened audit event total (no reuse-noise).
    expect(await auditCount(mother)).toBe(1);
  }, 60_000);

  it('race_repeated rounds keep the single-open invariant (interleaving stress)', async () => {
    for (let round = 0; round < 4; round++) {
      const mother = await newMother();
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => svc.openVisit(mother, operatorPrincipal(operator))),
      );
      expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
      expect(await openRowCount(mother)).toBe(1);
      expect(await auditCount(mother)).toBe(1);
    }
  }, 120_000);

  it('race_two concurrent opens: the loser resolves to the winner row with created:false', async () => {
    const mother = await newMother();
    const [a, b] = await Promise.all([
      svc.openVisit(mother, operatorPrincipal(operator)),
      svc.openVisit(mother, operatorPrincipal(operator)),
    ]);
    // exactly one created:true, one created:false, same id.
    expect([a.created, b.created].filter(Boolean).length).toBe(1);
    expect(a.visit.id).toBe(b.visit.id);
    expect(await openRowCount(mother)).toBe(1);
    expect(await auditCount(mother)).toBe(1);
  }, 60_000);
});
