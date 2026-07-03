import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { ensureCustodyTable } from './ensure-custody-table.js';
import { ensureReleaseTokensTable } from './ensure-release-tokens-table.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import {
  ChildcareReleaseService,
  hashReleaseToken,
} from '../../src/modules/childcare/childcare-release.service.js';
import { ChildcareEventPublisher } from '../../src/modules/childcare/childcare.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_child_release [layer=be] — MANDATORY §M+3.3 concurrent/double-release golden
// race (tech.md §Test Charter EDGE-2, non-skippable). REAL parallel transactions.
//
// The invariant: every check-in has EXACTLY ONE check-out. When N release requests
// for the SAME in_care record arrive at once, exactly ONE transitions
// in_care → released and stamps check_out_at; the losers are neutral no-op
// already_released. Asserted: exactly ONE released audit event and exactly ONE
// childcare.custody.released emission (no double metering). The service uses its OWN
// Drizzle pool so the N releases truly race over separate connections.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ChildcareReleaseService;
let events: ChildcareEventPublisher;
let releasedSpy: ReturnType<typeof vi.spyOn>;
let operator: string;
let nanuna: string;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdCustodyIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `relrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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

async function seedInCare(childId: string, motherId: string, visitId: string): Promise<string> {
  const rows = await sql`
    insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
    values (${childId}, ${motherId}, ${visitId}, ${nanuna}, 'in_care')
    returning id`;
  const id = rows[0]!.id as string;
  createdCustodyIds.add(id);
  return id;
}

async function seedToken(childId: string, motherId: string, rawCode: string): Promise<string> {
  const rows = await sql`
    insert into public.custody_release_tokens (child_id, mother_id, code_hash, expires_at)
    values (${childId}, ${motherId}, ${hashReleaseToken(rawCode)}, now() + interval '300 seconds')
    returning id`;
  return rows[0]!.id as string;
}

async function releasedRowsForChild(childId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.custody_records
    where child_id = ${childId} and status = 'released'`;
  return rows[0]!.n as number;
}

async function releasedAudits(custodyId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId}
      and action = 'childcare.custody.released'`;
  return rows[0]!.n as number;
}

async function checkOutStamps(custodyId: string): Promise<Date | null> {
  const rows = await sql`select check_out_at from public.custody_records where id = ${custodyId}`;
  return rows[0]!.check_out_at as Date | null;
}

beforeAll(async () => {
  sql = makeSql(6);
  await ensureCustodyTable(sql);
  await ensureReleaseTokensTable(sql);
  const db = createDbClient();
  events = new ChildcareEventPublisher();
  releasedSpy = vi.spyOn(events, 'publishReleased').mockImplementation(() => undefined);
  svc = new ChildcareReleaseService(db, events);
  operator = await seedUser('op', 'reception_admin');
  nanuna = await seedUser('n', 'nanuna');
}, 60_000);

afterAll(async () => {
  if (createdCustodyIds.size) {
    await sql`delete from public.audit_log where entity = 'custody_records' and entity_id in ${sql([...createdCustodyIds])}`;
  }
  if (createdChildIds.size) {
    await sql`delete from public.custody_release_tokens where child_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.custody_records where child_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  if (createdVisitIds.size) {
    await sql`delete from public.visits where id in ${sql([...createdVisitIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('§M+3.3 double-release golden race (EDGE-2) — real parallel txns', () => {
  it('edge2_N_concurrent_releases_of_same_record_release_exactly_once', async () => {
    const mother = await seedUser('m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    // Each concurrent request presents a valid bound token (distinct tokens, as if
    // the mother re-tapped confirm) — the guarded UPDATE, not the token, is the
    // serialization point.
    const N = 8;
    const tokens = await Promise.all(
      Array.from({ length: N }, (_, i) => seedToken(child, mother, `race${i}00`)),
    );
    void tokens;
    const raws = Array.from({ length: N }, (_, i) => `race${i}00`);

    releasedSpy.mockClear();

    // Fire all releases for the SAME record SIMULTANEOUSLY over separate connections.
    const results = await Promise.allSettled(
      raws.map((raw) => svc.release(child, raw, operatorPrincipal(operator))),
    );

    // No caller sees a 500.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const outcomes = results
      .filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.release>>> =>
          r.status === 'fulfilled',
      )
      .map((r) => r.value.result.status);

    const released = outcomes.filter((s) => s === 'released').length;
    const alreadyReleased = outcomes.filter((s) => s === 'already_released').length;

    // EXACTLY ONE genuine release; every loser is a neutral already_released no-op.
    expect(released).toBe(1);
    expect(alreadyReleased).toBe(N - 1);

    // The DB is the authority: exactly ONE released row, with exactly ONE check_out_at.
    expect(await releasedRowsForChild(child)).toBe(1);
    expect(await checkOutStamps(custodyId)).not.toBeNull();

    // Exactly ONE released audit event (§M+2) and exactly ONE metering emission
    // (no double metering, §M+3.4).
    expect(await releasedAudits(custodyId)).toBe(1);
    expect(releasedSpy).toHaveBeenCalledTimes(1);
  }, 120_000);

  it('edge2_repeated_rounds_keep_one_checkout_per_checkin', async () => {
    for (let round = 0; round < 3; round++) {
      const mother = await seedUser(`mr${round}`, 'mother');
      const visit = await openVisit(mother);
      const child = await newChild(mother);
      const custodyId = await seedInCare(child, mother, visit);
      const raws = Array.from({ length: 5 }, (_, i) => `rr${round}${i}00`);
      await Promise.all(raws.map((raw) => seedToken(child, mother, raw)));

      releasedSpy.mockClear();
      const results = await Promise.allSettled(
        raws.map((raw) => svc.release(child, raw, operatorPrincipal(operator))),
      );
      expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
      expect(await releasedRowsForChild(child)).toBe(1);
      expect(await releasedAudits(custodyId)).toBe(1);
      expect(releasedSpy).toHaveBeenCalledTimes(1);
    }
  }, 120_000);
});
