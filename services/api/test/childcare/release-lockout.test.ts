import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { ensureCustodyTable } from './ensure-custody-table.js';
import { ensureReleaseTokensTable } from './ensure-release-tokens-table.js';
import { ensureReleaseAttemptsTable } from './ensure-release-attempts-table.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import {
  ChildcareReleaseService,
  hashReleaseToken,
} from '../../src/modules/childcare/childcare-release.service.js';
import { ChildcareEventPublisher } from '../../src/modules/childcare/childcare.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_child_release [layer=be] — SEC-1 lockout (security round 1).
//
// The mother confirm token is a short desk PIN (min length 4) and is
// brute-forceable per child within/across TTL windows. The threat model
// (tech.md §Threat Model "Controls required") mandates: "Rate-limit + lockout on
// repeated failed tokens per child/operator (brute-force defense)." These tests
// prove the control:
//   * after N failed attempts, a further attempt is LOCKED/throttled — even with
//     the CORRECT token during the lockout window;
//   * the lockout is NEUTRAL — the response stays byte-identical
//     { result: { status: 'refused' } }, disclosing nothing distinguishing;
//   * the counter RESETS on a successful release;
//   * the security probe's brute-force scenario (25 wrong guesses) is throttled.
// ---------------------------------------------------------------------------

const LOCK_THRESHOLD = 5; // consecutive failures that engage the lock

let sql: postgres.Sql;
let svc: ChildcareReleaseService;
let events: ChildcareEventPublisher;
let releasedSpy: ReturnType<typeof vi.spyOn>;
let operator: string; // reception_admin

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdTokenIds = new Set<string>();
const createdCustodyIds = new Set<string>();
let nanuna: string;

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `rellock_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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
    values (${motherId}, 'Lockout Child', ${isoYearsAgo(3)})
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

async function seedToken(
  childId: string,
  motherId: string,
  rawCode: string,
  opts: { ttlSec?: number } = {},
): Promise<{ id: string; raw: string }> {
  const ttl = opts.ttlSec ?? 300;
  const rows = await sql`
    insert into public.custody_release_tokens
      (child_id, mother_id, code_hash, expires_at, consumed_at)
    values
      (${childId}, ${motherId}, ${hashReleaseToken(rawCode)},
       now() + (${ttl}::text || ' seconds')::interval, null)
    returning id`;
  const id = rows[0]!.id as string;
  createdTokenIds.add(id);
  return { id, raw: rawCode };
}

async function custodyStatus(custodyId: string): Promise<string> {
  const rows = await sql`select status from public.custody_records where id = ${custodyId}`;
  return rows[0]!.status as string;
}

async function lockedAudits(custodyId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId}
      and action = 'childcare.custody.release_locked'`;
  return rows[0]!.n as number;
}

async function attemptRow(
  childId: string,
  operatorId: string,
): Promise<{ failed_count: number; locked_until: Date | null } | null> {
  const rows = await sql`
    select failed_count, locked_until from public.release_attempts
    where child_id = ${childId} and operator_id = ${operatorId}`;
  return rows.length
    ? { failed_count: rows[0]!.failed_count as number, locked_until: rows[0]!.locked_until as Date | null }
    : null;
}

beforeAll(async () => {
  sql = makeSql(4);
  await ensureCustodyTable(sql);
  await ensureReleaseTokensTable(sql);
  await ensureReleaseAttemptsTable(sql);
  const db = createDbClient();
  events = new ChildcareEventPublisher();
  releasedSpy = vi.spyOn(events, 'publishReleased').mockImplementation(() => undefined);
  svc = new ChildcareReleaseService(db, events);
  operator = await seedUser('op', 'reception_admin');
  nanuna = await seedUser('n', 'nanuna');
}, 60_000);

afterAll(async () => {
  if (createdChildIds.size) {
    await sql`delete from public.release_attempts where child_id in ${sql([...createdChildIds])}`;
  }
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

describe('us_child_release [be] — SEC-1 failed-release lockout', () => {
  // After LOCK_THRESHOLD consecutive wrong tokens, further attempts are locked —
  // and a CORRECT token presented during the window is STILL refused (the lock is
  // checked BEFORE token verification). The child never releases while locked.
  it('lock1_correct_token_is_refused_during_lockout_window', async () => {
    const mother = await seedUser('m1', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    // the REAL token bound to this child/mother.
    const good = await seedToken(child, mother, '482913');

    // LOCK_THRESHOLD wrong guesses ⇒ engage the lock.
    for (let i = 0; i < LOCK_THRESHOLD; i++) {
      const r = await svc.release(child, `00000${i}`, operatorPrincipal(operator));
      expect(r.result.status).toBe('refused');
    }
    // counter reached the threshold and the lock is set.
    const after = await attemptRow(child, operator);
    expect(after?.failed_count).toBeGreaterThanOrEqual(LOCK_THRESHOLD);
    expect(after?.locked_until).not.toBeNull();

    // now present the CORRECT token — it must STILL be refused (throttled), and the
    // child must NOT release.
    const locked = await svc.release(child, good.raw, operatorPrincipal(operator));
    expect(locked.result.status).toBe('refused');
    expect(await custodyStatus(custodyId)).toBe('in_care');

    // exactly one release_locked audit event (the single into-lock transition).
    expect(await lockedAudits(custodyId)).toBe(1);
  });

  // The lockout is NEUTRAL — the locked refusal is byte-identical to an ordinary
  // wrong-token refusal ({ result: { status: 'refused' } }), disclosing nothing
  // distinguishing (no "locked" status, no retry-after, no field-level reason).
  it('lock2_lockout_refusal_is_byte_identical_to_ordinary_refusal', async () => {
    const mother = await seedUser('m2', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    await seedInCare(child, mother, visit);
    const good = await seedToken(child, mother, '135791');

    // one ordinary wrong-token refusal (below threshold) — the reference shape.
    const ordinary = await svc.release(child, '999999', operatorPrincipal(operator));
    expect(ordinary.result.status).toBe('refused');
    const ordinaryJson = JSON.stringify(ordinary);

    // drive to lockout.
    for (let i = 1; i < LOCK_THRESHOLD; i++) {
      await svc.release(child, `11111${i}`, operatorPrincipal(operator));
    }
    // a locked refusal (correct token, but locked).
    const lockedRes = await svc.release(child, good.raw, operatorPrincipal(operator));
    expect(JSON.stringify(lockedRes)).toBe(ordinaryJson);
    expect(lockedRes).toEqual({ result: { status: 'refused' } });
  });

  // A successful release RESETS the counter — a fresh attempt streak starts from
  // zero after a legitimate pickup.
  it('lock3_counter_resets_on_successful_release', async () => {
    const mother = await seedUser('m3', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    const good = await seedToken(child, mother, '246810');

    // a few failures below the threshold, then a legit release.
    for (let i = 0; i < LOCK_THRESHOLD - 1; i++) {
      await svc.release(child, `22222${i}`, operatorPrincipal(operator));
    }
    const before = await attemptRow(child, operator);
    expect(before?.failed_count).toBe(LOCK_THRESHOLD - 1);

    const ok = await svc.release(child, good.raw, operatorPrincipal(operator));
    expect(ok.result.status).toBe('released');
    expect(await custodyStatus(custodyId)).toBe('released');

    // counter reset to 0 (or cleared) with no active lock.
    const after = await attemptRow(child, operator);
    expect(after?.failed_count ?? 0).toBe(0);
    expect(after?.locked_until ?? null).toBeNull();
  });

  // The security probe's brute-force scenario: 25 wrong guesses against one child
  // are throttled — the lock engages long before the 25th and stays engaged, so the
  // correct token can never be found by guessing within the window.
  it('lock4_bruteforce_25_wrong_guesses_is_throttled', async () => {
    const mother = await seedUser('m4', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    // a token exists but the attacker does not know it.
    await seedToken(child, mother, '314159');

    let refusedCount = 0;
    for (let i = 0; i < 25; i++) {
      const r = await svc.release(child, `guess${i}`, operatorPrincipal(operator));
      if (r.result.status === 'refused') refusedCount++;
    }
    // every one of the 25 guesses was refused; the child never released.
    expect(refusedCount).toBe(25);
    expect(await custodyStatus(custodyId)).toBe('in_care');

    // the lock engaged (once) and remains set — subsequent guesses were throttled,
    // not fresh independent token checks.
    expect(await lockedAudits(custodyId)).toBe(1);
    const row = await attemptRow(child, operator);
    expect(row?.locked_until).not.toBeNull();
    expect((row!.locked_until as Date).getTime()).toBeGreaterThan(Date.now());
  });
});
