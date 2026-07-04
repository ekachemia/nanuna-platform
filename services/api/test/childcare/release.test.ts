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
// us_child_release [layer=be] — happy path + boundary/edge coverage
// (tech.md §Test Charter). Drives ChildcareReleaseService against the REAL dev DB.
// The MANDATORY §M+3.3 concurrent/double-release golden race (EDGE-2) lives in
// release-race.test.ts. This file covers AC-1..AC-5 + EDGE-1/EDGE-3/EDGE-4.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ChildcareReleaseService;
let events: ChildcareEventPublisher;
let releasedSpy: ReturnType<typeof vi.spyOn>;
let operator: string; // reception_admin
let nanuna: string;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdTokenIds = new Set<string>();
const createdCustodyIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `rel_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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
    values (${motherId}, 'Release Child', ${isoYearsAgo(3)})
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

/** Seed an in_care custody record directly (this is the sibling story's output). */
async function seedInCare(
  childId: string,
  motherId: string,
  visitId: string,
): Promise<string> {
  const rows = await sql`
    insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
    values (${childId}, ${motherId}, ${visitId}, ${nanuna}, 'in_care')
    returning id`;
  const id = rows[0]!.id as string;
  createdCustodyIds.add(id);
  return id;
}

/** Seed a mother confirm token (issuance is OOS-4; tests insert directly, DEP-4). */
async function seedToken(
  childId: string,
  motherId: string,
  rawCode: string,
  opts: { ttlSec?: number; consumed?: boolean } = {},
): Promise<{ id: string; raw: string }> {
  const ttl = opts.ttlSec ?? 300;
  const rows = await sql`
    insert into public.custody_release_tokens
      (child_id, mother_id, code_hash, expires_at, consumed_at)
    values
      (${childId}, ${motherId}, ${hashReleaseToken(rawCode)},
       now() + (${ttl}::text || ' seconds')::interval,
       ${opts.consumed ? sql`now()` : null})
    returning id`;
  const id = rows[0]!.id as string;
  createdTokenIds.add(id);
  return { id, raw: rawCode };
}

async function custodyStatus(custodyId: string): Promise<{ status: string; checkOutAt: Date | null }> {
  const rows = await sql`
    select status, check_out_at from public.custody_records where id = ${custodyId}`;
  return { status: rows[0]!.status as string, checkOutAt: rows[0]!.check_out_at as Date | null };
}

async function releasedAudits(custodyId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId}
      and action = 'childcare.custody.released'`;
  return rows[0]!.n as number;
}

async function refusedAudits(custodyId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId}
      and action = 'childcare.custody.release_refused'`;
  return rows[0]!.n as number;
}

async function tokenConsumed(tokenId: string): Promise<boolean> {
  const rows = await sql`
    select consumed_at from public.custody_release_tokens where id = ${tokenId}`;
  return rows[0]!.consumed_at !== null;
}

async function auditPayloadsFor(custodyId: string): Promise<string> {
  const rows = await sql`
    select coalesce(before::text,'') || '|' || coalesce(after::text,'') as p
    from public.audit_log
    where entity = 'custody_records' and entity_id = ${custodyId}`;
  return rows.map((r) => r.p as string).join('\n');
}

beforeAll(async () => {
  sql = makeSql(4);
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

describe('us_child_release [be] — mother-only release', () => {
  // AC-1 + AC-2 + AC-4: valid bound token releases, stamps check_out_at, consumes
  // token, audits released, emits the metering signal.
  it('ac1_release_closes_in_care_to_released_with_valid_mother_token', async () => {
    const mother = await seedUser('m', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    const tok = await seedToken(child, mother, '482913');

    releasedSpy.mockClear();
    const res = await svc.release(child, tok.raw, operatorPrincipal(operator));

    expect(res.result.status).toBe('released');
    if (res.result.status === 'released') {
      expect(res.result.custodyId).toBe(custodyId);
      expect(res.result.childId).toBe(child);
      expect(new Date(res.result.checkOutAt).getTime()).toBeGreaterThan(0);
    }
    const cs = await custodyStatus(custodyId);
    expect(cs.status).toBe('released');
    expect(cs.checkOutAt).not.toBeNull();
    // AC-1: exactly one released audit event (§M+2).
    expect(await releasedAudits(custodyId)).toBe(1);
    // token consumed (single-use).
    expect(await tokenConsumed(tok.id)).toBe(true);
    // AC-4: exactly one metering signal emitted.
    expect(releasedSpy).toHaveBeenCalledTimes(1);
    expect(releasedSpy.mock.calls[0]![0]).toMatchObject({
      type: 'childcare.custody.released',
      custodyId,
      childId: child,
      motherId: mother,
      visitId: visit,
    });
  });

  // AC-2 / AC-3 / EDGE-1: a token bound to a DIFFERENT mother does not authorize.
  it('ac2_wrong_mother_token_is_refused_child_stays_in_care', async () => {
    const mother = await seedUser('m2a', 'mother');
    const otherMother = await seedUser('m2b', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    // token bound to a DIFFERENT mother_id for the SAME child (§M+3.5 mismatch).
    const wrong = await seedToken(child, otherMother, '111222');

    const res = await svc.release(child, wrong.raw, operatorPrincipal(operator));

    expect(res.result.status).toBe('refused');
    const cs = await custodyStatus(custodyId);
    expect(cs.status).toBe('in_care'); // AC-3: no release
    expect(cs.checkOutAt).toBeNull(); // no check_out_at written
    // EDGE-1: the refusal is audited as a safety event.
    expect(await refusedAudits(custodyId)).toBe(1);
    expect(await releasedAudits(custodyId)).toBe(0);
    // the wrong token was NOT consumed.
    expect(await tokenConsumed(wrong.id)).toBe(false);
  });

  // EDGE-1: a token for a DIFFERENT child (right mother) does not authorize.
  it('ac2b_wrong_child_token_is_refused', async () => {
    const mother = await seedUser('m2c', 'mother');
    const visit = await openVisit(mother);
    const childA = await newChild(mother);
    const childB = await newChild(mother);
    const custodyA = await seedInCare(childA, mother, visit);
    // token bound to child B (same mother) — presented to release child A.
    const tokB = await seedToken(childB, mother, '333444');

    const res = await svc.release(childA, tokB.raw, operatorPrincipal(operator));

    expect(res.result.status).toBe('refused');
    expect((await custodyStatus(custodyA)).status).toBe('in_care');
    expect(await refusedAudits(custodyA)).toBe(1);
    expect(await tokenConsumed(tokB.id)).toBe(false);
  });

  // AC-3: no token / an invalid (unknown) token refuses; no state change.
  it('ac3_invalid_or_missing_token_is_refused', async () => {
    const mother = await seedUser('m3', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    // NO token seeded for this child at all — present a plausible but unknown code.
    const res = await svc.release(child, '999000', operatorPrincipal(operator));

    expect(res.result.status).toBe('refused');
    const cs = await custodyStatus(custodyId);
    expect(cs.status).toBe('in_care');
    expect(cs.checkOutAt).toBeNull();
    expect(await refusedAudits(custodyId)).toBe(1);
  });

  // EDGE-4 TTL boundary (near-side): a token still WITHIN its TTL authorizes.
  // Pairs with edge4_expired_token_is_refused (the far side) — tech.md Test Charter
  // "valid at expires_at - 1s, refused at/after expires_at". Uses a small positive
  // TTL so we assert the live boundary is honoured (not just the expired side).
  it('edge4_token_just_before_expiry_still_releases', async () => {
    const mother = await seedUser('m4c', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    // ~5s of life remaining — comfortably inside a single release round-trip, but
    // proves the TTL check is a strict "> now()" (live), not a coincidental pass.
    const nearExpiry = await seedToken(child, mother, '135791', { ttlSec: 5 });

    const res = await svc.release(child, nearExpiry.raw, operatorPrincipal(operator));

    expect(res.result.status).toBe('released');
    expect((await custodyStatus(custodyId)).status).toBe('released');
    expect(await releasedAudits(custodyId)).toBe(1);
    expect(await tokenConsumed(nearExpiry.id)).toBe(true);
  });

  // EDGE-4: an EXPIRED token does not authorize (TTL boundary).
  it('edge4_expired_token_is_refused', async () => {
    const mother = await seedUser('m4a', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    // already expired (ttl in the past).
    const expired = await seedToken(child, mother, '555666', { ttlSec: -1 });

    const res = await svc.release(child, expired.raw, operatorPrincipal(operator));

    expect(res.result.status).toBe('refused');
    expect((await custodyStatus(custodyId)).status).toBe('in_care');
    expect(await refusedAudits(custodyId)).toBe(1);
    expect(await tokenConsumed(expired.id)).toBe(false);
  });

  // EDGE-4: an already-CONSUMED (reused) token does not authorize.
  it('edge4_reused_consumed_token_is_refused', async () => {
    const mother = await seedUser('m4b', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    const consumed = await seedToken(child, mother, '777888', { consumed: true });

    const res = await svc.release(child, consumed.raw, operatorPrincipal(operator));

    expect(res.result.status).toBe('refused');
    expect((await custodyStatus(custodyId)).status).toBe('in_care');
    expect(await refusedAudits(custodyId)).toBe(1);
  });

  // EDGE-3: releasing a record with no in_care row ⇒ neutral already_released.
  it('edge3_no_in_care_record_returns_already_released', async () => {
    const mother = await seedUser('m5', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    // custody row seeded then flipped to released up front.
    const custodyId = await seedInCare(child, mother, visit);
    await sql`update public.custody_records set status='released', check_out_at=now() where id=${custodyId}`;
    const tok = await seedToken(child, mother, '121212');

    const res = await svc.release(child, tok.raw, operatorPrincipal(operator));

    expect(res.result.status).toBe('already_released');
    // no second check_out_at overwrite, no duplicate audit/metering.
    expect(await releasedAudits(custodyId)).toBe(0);
    // idempotent no-op: the token is NOT consumed (nothing to release).
    expect(await tokenConsumed(tok.id)).toBe(false);
  });

  // EDGE-3 serial: a second release of the same child returns already_released.
  it('edge3_second_release_is_idempotent_already_released', async () => {
    const mother = await seedUser('m6', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    const tok = await seedToken(child, mother, '343434');

    const first = await svc.release(child, tok.raw, operatorPrincipal(operator));
    expect(first.result.status).toBe('released');

    // second attempt (even with a fresh token) is a neutral no-op.
    const tok2 = await seedToken(child, mother, '565656');
    const second = await svc.release(child, tok2.raw, operatorPrincipal(operator));
    expect(second.result.status).toBe('already_released');

    expect((await custodyStatus(custodyId)).status).toBe('released');
    expect(await releasedAudits(custodyId)).toBe(1); // only the first
    expect(await tokenConsumed(tok2.id)).toBe(false); // second token untouched
  });

  // AC-5: releasing one child never touches another in_care child.
  it('ac5_each_child_released_independently', async () => {
    const mother = await seedUser('m7', 'mother');
    const visit = await openVisit(mother);
    const childA = await newChild(mother);
    const childB = await newChild(mother);
    const custodyA = await seedInCare(childA, mother, visit);
    const custodyB = await seedInCare(childB, mother, visit);
    const tokA = await seedToken(childA, mother, '909090');

    const res = await svc.release(childA, tokA.raw, operatorPrincipal(operator));
    expect(res.result.status).toBe('released');

    expect((await custodyStatus(custodyA)).status).toBe('released');
    // the sibling stays in_care and keeps metering.
    const csB = await custodyStatus(custodyB);
    expect(csB.status).toBe('in_care');
    expect(csB.checkOutAt).toBeNull();
  });

  // Redaction (§M+2): the raw PIN NEVER appears in any audit payload.
  it('redaction_raw_pin_never_appears_in_audit', async () => {
    const mother = await seedUser('m8', 'mother');
    const visit = await openVisit(mother);
    const child = await newChild(mother);
    const custodyId = await seedInCare(child, mother, visit);
    const rawPin = '246810';
    const tok = await seedToken(child, mother, rawPin);

    await svc.release(child, tok.raw, operatorPrincipal(operator));

    // also exercise a refusal audit for the same custody? released already; assert
    // the successful-release audit carries NO raw PIN.
    const payloads = await auditPayloadsFor(custodyId);
    expect(payloads).not.toContain(rawPin);
    expect(payloads).not.toContain(hashReleaseToken(rawPin));
  });
});
