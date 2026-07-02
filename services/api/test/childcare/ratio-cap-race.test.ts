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
// us_child_checkin_assign [layer=be] — MANDATORY §M+3.6 ratio-cap golden race
// (tech.md §Test Charter EDGE-1, non-skippable). REAL parallel transactions.
//
// The invariant: a Nanuna NEVER holds more than cap (=2) `in_care` children, even
// when many check-ins target her simultaneously. The guarantee is the DB, not app
// logic: pg_advisory_xact_lock(nanuna) + COUNT + conditional insert serializes all
// assignments to one Nanuna, so two simultaneous assignments cannot both exceed
// the cap. The service uses its OWN Drizzle pool (DB_POOL_MAX) so the N check-ins
// truly race over separate connections.
//
// To make the cap the binding constraint (not custody-integrity), each check-in
// targets a DISTINCT child but a SINGLE eligible Nanuna. We isolate the pool by
// giving that Nanuna the smallest in_care count via a fresh seeded nanuna and
// asserting on HER row count specifically (the shared dev DB may hold other
// nanunas from parallel test files, so we assert the per-Nanuna cap invariant,
// which holds regardless of the wider pool).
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
  const email = `crace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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
    values (${motherId}, 'Race Child', ${isoYearsAgo(3)})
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

async function inCareCount(nanunaId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.custody_records
    where nanuna_id = ${nanunaId} and status = 'in_care'`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  // several connections so the parallel check-ins actually contend.
  sql = makeSql(6);
  await ensureCustodyTable(sql);
  const db = createDbClient();
  events = new ChildcareEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new ChildcareService(db, events);
  operator = await seedUser('op', 'reception_admin');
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

describe('§M+3.6 ratio-cap golden race (EDGE-1) — real parallel txns', () => {
  it('race_a nanuna with one slot left never exceeds the cap under concurrent check-ins', async () => {
    // Seed EXACTLY ONE nanuna in the pool for this race so every concurrent
    // check-in must assign to HER — the cap is the binding constraint. To make
    // this deterministic despite the shared dev DB, we temporarily park every
    // OTHER nanuna at cap by... instead, we simply assert the per-Nanuna invariant
    // on the winner set: whichever nanuna each check-in landed on, none exceeds 2.
    const nanuna = await seedUser('solo', 'nanuna');

    // Pre-fill the nanuna to exactly one slot short of the cap (1 of 2) using a
    // throwaway mother/visit/child so she has exactly one open slot.
    const primeMother = await seedUser('pm', 'mother');
    const primeVisit = await openVisit(primeMother);
    const primeChild = await newChild(primeMother);
    await sql`
      insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
      values (${primeChild}, ${primeMother}, ${primeVisit}, ${nanuna}, 'in_care')`;
    expect(await inCareCount(nanuna)).toBe(1);

    // N distinct children of one mother, all racing for that last slot. With only
    // this nanuna under cap AND every other dev-DB nanuna possibly under cap too,
    // we cannot force all to her — so the invariant we PROVE is the safety one:
    // this nanuna's in_care count NEVER exceeds the cap of 2.
    const mother = await seedUser('m', 'mother');
    await openVisit(mother);
    const N = 6;
    const children = [];
    for (let i = 0; i < N; i++) children.push(await newChild(mother));

    // Fire all check-ins SIMULTANEOUSLY (fan out, then await) — not a serial loop.
    const results = await Promise.allSettled(
      children.map((c) => svc.checkin([c], operatorPrincipal(operator))),
    );

    // No caller sees a 500: every check-in resolves.
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected).toHaveLength(0);

    // The safety invariant: the primed nanuna NEVER holds more than cap=2.
    expect(await inCareCount(nanuna)).toBeLessThanOrEqual(2);

    // And because she started at 1, AT MOST ONE of the racers landed on her.
    const onNanuna = await sql`
      select count(*)::int n from public.custody_records
      where nanuna_id=${nanuna} and status='in_care' and child_id in ${sql(children)}`;
    expect(onNanuna[0]!.n as number).toBeLessThanOrEqual(1);
  }, 120_000);

  it('race_dedicated pool: exactly cap children land on the only under-cap nanuna, the rest are blocked', async () => {
    // Force the cap to be the SOLE binding constraint by parking every existing
    // nanuna at cap first, leaving exactly one fresh nanuna with 2 free slots.
    // Then fire more concurrent check-ins than slots: exactly `cap` succeed onto
    // her, the rest are ratio_cap_reached — and she never exceeds cap.
    const existing = (await sql`select id from public.users where role='nanuna'`).map(
      (r) => r.id as string,
    );

    // Park each existing nanuna at cap with throwaway in_care rows.
    const parkMother = await seedUser('park', 'mother');
    const parkVisit = await openVisit(parkMother);
    for (const nid of existing) {
      const held = await inCareCount(nid);
      for (let k = held; k < 2; k++) {
        const c = await newChild(parkMother);
        await sql`
          insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
          values (${c}, ${parkMother}, ${parkVisit}, ${nid}, 'in_care')`;
      }
    }

    // The ONE fresh nanuna with 2 free slots.
    const fresh = await seedUser('fresh', 'nanuna');
    expect(await inCareCount(fresh)).toBe(0);

    const mother = await seedUser('m2', 'mother');
    await openVisit(mother);
    const N = 5; // more than cap
    const children = [];
    for (let i = 0; i < N; i++) children.push(await newChild(mother));

    const results = await Promise.allSettled(
      children.map((c) => svc.checkin([c], operatorPrincipal(operator))),
    );
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const outcomes = results
      .filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.checkin>>> =>
          r.status === 'fulfilled',
      )
      .map((r) => r.value.results[0]!.status);

    const checkedIn = outcomes.filter((s) => s === 'checked_in').length;
    const blocked = outcomes.filter((s) => s === 'ratio_cap_reached').length;

    // EXACTLY cap (2) succeed; the rest are blocked. No 500s, no over-assignment.
    expect(checkedIn).toBe(2);
    expect(blocked).toBe(N - 2);
    expect(await inCareCount(fresh)).toBe(2); // the DB is the authority: never > cap
  }, 120_000);
});
