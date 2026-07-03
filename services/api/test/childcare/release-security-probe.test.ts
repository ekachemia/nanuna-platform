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
// SECURITY PROBE — us_child_release (Security stage, sensitivity: true).
// Adversarial tests of the tech.md §Threat Model pain points that the functional
// release suite does not fully pin: timing side-channel, brute-force / rate-limit
// absence, neutral-refusal indistinguishability, token/PII non-leakage, and
// operator/IDOR bypass. Drives the REAL ChildcareReleaseService against the live
// dev DB. All seeded rows cleaned up in afterAll.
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
  const email = `secp_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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
    values (${motherId}, 'Probe Child', ${isoYearsAgo(3)})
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
  opts: { ttlSec?: number; consumed?: boolean } = {},
): Promise<string> {
  const ttl = opts.ttlSec ?? 300;
  await sql`
    insert into public.custody_release_tokens
      (child_id, mother_id, code_hash, expires_at, consumed_at)
    values
      (${childId}, ${motherId}, ${hashReleaseToken(rawCode)},
       now() + (${ttl}::text || ' seconds')::interval,
       ${opts.consumed ? sql`now()` : null})`;
  return rawCode;
}

async function custodyStatus(custodyId: string): Promise<{ status: string; checkOutAt: Date | null }> {
  const rows = await sql`
    select status, check_out_at from public.custody_records where id = ${custodyId}`;
  return { status: rows[0]!.status as string, checkOutAt: rows[0]!.check_out_at as Date | null };
}

async function auditRows(custodyId: string): Promise<Array<{ action: string; payload: string }>> {
  const rows = await sql`
    select action, coalesce(before::text,'') || '|' || coalesce(after::text,'') as payload
    from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId}`;
  return rows.map((r) => ({ action: r.action as string, payload: r.payload as string }));
}

beforeAll(async () => {
  sql = makeSql(2);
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
  // Clean up in FK-safe order: audit -> tokens -> custody -> children -> visits ->
  // users. custody_records.nanuna_id FKs users, so custody MUST go before users.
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

describe('SECURITY PROBE — us_child_release', () => {
  // PAIN POINT: Neutral refusal (no oracle). wrong-code / wrong-mother /
  // wrong-child / expired / reused / no-record must ALL yield the SAME neutral
  // { status: 'refused' } (or already_released for the no-open-record case) with
  // NO distinguishing field. A distinguishing signal would be an oracle.
  it('probe_all_refusal_modes_return_identical_neutral_shape', async () => {
    const mother = await seedUser('nr_m', 'mother');
    const other = await seedUser('nr_o', 'mother');
    const visit = await openVisit(mother);

    // Each scenario: a fresh in_care child + a token crafted to fail one way.
    const scenarios: Array<{ name: string; run: () => Promise<unknown> }> = [];

    // wrong (unknown) code
    {
      const child = await newChild(mother);
      await seedInCare(child, mother, visit);
      await seedToken(child, mother, 'CORRECT-AAA');
      scenarios.push({ name: 'wrong_code', run: () => svc.release(child, 'WRONG-ZZZ', operatorPrincipal(operator)) });
    }
    // wrong mother
    {
      const child = await newChild(mother);
      await seedInCare(child, mother, visit);
      await seedToken(child, other, 'BOUND-OTHER-MOM');
      scenarios.push({ name: 'wrong_mother', run: () => svc.release(child, 'BOUND-OTHER-MOM', operatorPrincipal(operator)) });
    }
    // wrong child (right mother, token for a different child)
    {
      const childA = await newChild(mother);
      const childB = await newChild(mother);
      await seedInCare(childA, mother, visit);
      await seedToken(childB, mother, 'BOUND-CHILD-B');
      scenarios.push({ name: 'wrong_child', run: () => svc.release(childA, 'BOUND-CHILD-B', operatorPrincipal(operator)) });
    }
    // expired
    {
      const child = await newChild(mother);
      await seedInCare(child, mother, visit);
      await seedToken(child, mother, 'EXPIRED-CODE', { ttlSec: -5 });
      scenarios.push({ name: 'expired', run: () => svc.release(child, 'EXPIRED-CODE', operatorPrincipal(operator)) });
    }
    // reused / consumed
    {
      const child = await newChild(mother);
      await seedInCare(child, mother, visit);
      await seedToken(child, mother, 'REUSED-CODE', { consumed: true });
      scenarios.push({ name: 'reused', run: () => svc.release(child, 'REUSED-CODE', operatorPrincipal(operator)) });
    }

    const results = await Promise.all(scenarios.map((s) => s.run()));
    // Every refusal mode must serialize to the SAME neutral shape.
    const shapes = results.map((r) => JSON.stringify(r));
    const uniqueShapes = new Set(shapes);
    // All five above are genuine refusals — must be byte-identical { result: { status: 'refused' } }.
    expect(uniqueShapes.size).toBe(1);
    expect(shapes[0]).toBe(JSON.stringify({ result: { status: 'refused' } }));
  });

  // PAIN POINT: Neutral refusal must not leak the correct PIN, mother identity,
  // or which check failed — anywhere in the serialized response.
  it('probe_refusal_response_carries_no_pin_no_identity_no_reason', async () => {
    const mother = await seedUser('lk_m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    await seedInCare(child, mother, visit);
    const correct = 'SUPER-SECRET-PIN-42';
    await seedToken(child, mother, correct);

    const res = await svc.release(child, 'attacker-guess', operatorPrincipal(operator));
    const blob = JSON.stringify(res);
    expect(res.result.status).toBe('refused');
    expect(blob).not.toContain(correct); // no correct PIN
    expect(blob).not.toContain(mother); // no mother id
    expect(blob).not.toMatch(/expired|consumed|wrong|mismatch|reason|hash/i); // no failure reason
  });

  // PAIN POINT: Success response and audit payload carry NO raw token (redaction).
  it('probe_success_response_and_audit_never_contain_raw_token', async () => {
    const mother = await seedUser('rd_m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    const raw = 'RAW-PIN-DO-NOT-LEAK-9137';
    await seedToken(child, mother, raw);

    const res = await svc.release(child, raw, operatorPrincipal(operator));
    expect(res.result.status).toBe('released');
    expect(JSON.stringify(res)).not.toContain(raw);

    const audits = await auditRows(custodyId);
    expect(audits.some((a) => a.action === 'childcare.custody.released')).toBe(true);
    for (const a of audits) {
      expect(a.payload).not.toContain(raw); // raw PIN never in before/after
      expect(a.payload).not.toContain(hashReleaseToken(raw)); // nor the hash
    }
  });

  // PAIN POINT: Timing side-channel. A wrong token of the SAME length as the
  // correct one must not be distinguishable by timing from a wrong token of a
  // DIFFERENT length (the code uses timingSafeEqual + a length-oracle guard).
  // We assert the compare path does not short-circuit on length: same-length and
  // diff-length wrong guesses both refuse, and the mean timing gap is not a stable
  // large oracle. This is a smoke/robustness check, not a statistical proof.
  it('probe_timing_no_gross_length_oracle_on_wrong_token', async () => {
    const mother = await seedUser('tm_m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    await seedInCare(child, mother, visit);
    // correct code is long & high-entropy (QR-style)
    const correct = 'Zx7Qw9Lp3Rt5Vn1Bh8Kc2Md4Fg6Ss0';
    await seedToken(child, mother, correct);

    const sameLen = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'; // 30 chars, wrong content, correct length
    const diffLen = 'A'; // 1 char, wrong length
    const N = 12;
    const time = async (code: string): Promise<number> => {
      const t0 = process.hrtime.bigint();
      const r = await svc.release(child, code, operatorPrincipal(operator));
      const t1 = process.hrtime.bigint();
      expect((r as { result: { status: string } }).result.status).toBe('refused');
      return Number(t1 - t0) / 1e6; // ms (dominated by DB round-trip, not the compare)
    };
    const sames: number[] = [];
    const diffs: number[] = [];
    for (let i = 0; i < N; i++) {
      sames.push(await time(sameLen));
      diffs.push(await time(diffLen));
    }
    const med = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    // Both refuse (no length short-circuit that would reveal correctness).
    // Assert the length-based timing gap is not a gross oracle — sub-millisecond
    // hash-compare differences are swamped by the DB round-trip, so any real gap
    // here would have to be large to be exploitable. We only guard against a gross
    // (>5x) systematic gap, which would indicate the compare short-circuits.
    const ratio = med(sames) / Math.max(med(diffs), 0.001);
    expect(ratio).toBeGreaterThan(0.1);
    expect(ratio).toBeLessThan(10);
  });

  // PAIN POINT: Token binding — a valid token for child A / mother A cannot
  // release a DIFFERENT in_care child (child C) of the SAME mother. (defense in
  // depth beyond the functional wrong-child test)
  it('probe_valid_token_cannot_release_a_different_childs_record', async () => {
    const mother = await seedUser('bd_m', 'mother');
    const visit = await openVisit(mother);
    const childA = await newChild(mother);
    const childC = await newChild(mother);
    const custodyC = await seedInCare(childC, mother, visit);
    await seedInCare(childA, mother, visit);
    // a perfectly valid token for child A
    await seedToken(childA, mother, 'VALID-FOR-A');

    // present child A's token but ask to release child C
    const res = await svc.release(childC, 'VALID-FOR-A', operatorPrincipal(operator));
    expect(res.result.status).toBe('refused');
    expect((await custodyStatus(custodyC)).status).toBe('in_care');
  });

  // PAIN POINT: Brute-force — MEASURE whether repeated wrong guesses against the
  // same child are rate-limited / locked out. The threat model §Controls REQUIRES
  // "rate-limit + lockout on repeated failed tokens per child/operator". We fire
  // many wrong guesses then a correct one and observe whether the service throttles.
  //
  // SECURITY ROUND 2 (SEC-1 CLOSED): the lockout fix (migration 0023 release_attempts,
  // per-(child,operator) threshold 5 / 15-min, PR #94) is now in place. This probe was
  // originally a round-1 negative baseline (it asserted 25 guesses were NEVER throttled
  // and the correct token STILL released after them, documenting the vulnerability).
  // It is now INVERTED to assert the FIXED behaviour: the lock engages, and the correct
  // token is refused during the lockout window (child never releases by brute force).
  // The canonical fix assertions live in release-lockout.test.ts; this probe stays a
  // green regression asset for the closed finding.
  it('probe_brute_force_repeated_wrong_guesses_is_now_throttled', async () => {
    const mother = await seedUser('bf_m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    await seedToken(child, mother, 'THE-REAL-CODE');

    const ATTEMPTS = 25;
    let refusals = 0;
    for (let i = 0; i < ATTEMPTS; i++) {
      const r = await svc.release(child, `guess-${i}`, operatorPrincipal(operator));
      if ((r as { result: { status: string } }).result.status === 'refused') refusals++;
    }
    // After the wrong guesses the child is inside an active lockout window, so the
    // CORRECT code is now REFUSED (round-1 leaked here; SEC-1 closes it). Guessing is
    // bounded — a locked child cannot be released even with the real token.
    const finalDuringLock = await svc.release(child, 'THE-REAL-CODE', operatorPrincipal(operator));
    const correctStillReleases =
      (finalDuringLock as { result: { status: string } }).result.status === 'released';

    // Expose the measured facts so the run log records the closed finding.
    // eslint-disable-next-line no-console
    console.log(
      `[brute-force probe / SEC-1 closed] attempts=${ATTEMPTS} refusals=${refusals} ` +
        `correctRefusedDuringLock=${!correctStillReleases}`,
    );

    // Every failed attempt is still audited (safety trail intact) AND now bounded.
    const audits = await auditRows(custodyId);
    const refusedAudits = audits.filter((a) => a.action === 'childcare.custody.release_refused').length;
    const lockedAudits = audits.filter((a) => a.action === 'childcare.custody.release_locked').length;

    // Assertions capture the FIXED (throttled) behaviour — SEC-1 CLOSED:
    expect(refusals).toBe(ATTEMPTS); // all 25 wrong guesses refused (neutral)
    expect(refusedAudits).toBeGreaterThanOrEqual(ATTEMPTS); // all audited
    expect(lockedAudits).toBe(1); // the lock engaged exactly once (into-lock transition)
    expect(correctStillReleases).toBe(false); // correct token REFUSED while locked
    expect((await custodyStatus(custodyId)).status).toBe('in_care'); // child never released
  });
});
