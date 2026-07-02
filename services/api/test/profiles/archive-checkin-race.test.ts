import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { ensureCustodyTable } from '../childcare/ensure-custody-table.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ProfilesService } from '../../src/modules/profiles/profiles.service.js';
import { TenantScopeService } from '../../src/modules/identity/auth/index.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_edit_child_profile [layer=be] — MANDATORY archive ∥ check-in golden race
// (tech.md §Test Charter / NFR-2 / D-5). REAL parallel transactions, no mocks.
//
// The invariant: a child can NEVER be both `archived_at` set AND holding an open
// `in_care` custody record. Exactly one of {archive, check-in} wins.
//
// SERIALIZATION CONTRACT (D-5 — the cooperating lock): both paths take
//   SELECT ... FROM public.children WHERE id=:child FOR UPDATE
// on the SAME children row. Locking children in the archive path ALONE does not
// serialize check-in (which inserts into custody_records, a different table) —
// the guarantee holds only because check-in takes the same children lock and
// asserts archived_at IS NULL before inserting.
//
// FORWARD-COMPATIBILITY: public.custody_records is owned by the CHILDCARE epic
// (us_child_checkin_assign) and does not exist yet. The production archive guard
// is forward-compatible via to_regclass (proven absent in archive-child.test.ts).
// To exercise the guard's ACTIVE path AND the cooperating check-in here, this
// test stands up a THROWAWAY fixture table public.custody_records with just the
// columns the guard reads (child_id, status) plus the same FOR UPDATE protocol
// us_child_checkin_assign is contractually required to honor, then DROPs it in
// afterAll. It does NOT create the real childcare migration — that is childcare's.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ProfilesService;
let mother: string;
let nanuna: string; // real FK target for the cooperating custody insert
let visit: string; // the mother's open visit — visit_id FK target
const createdChildIds = new Set<string>();
const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();

function principal(motherId: string): Principal {
  return { userId: motherId, role: 'mother', motherId };
}

const isoYearsAgo = (years: number): string => {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
};

async function newChild(): Promise<string> {
  const res = await svc.createChild({ name: 'Race', dateOfBirth: isoYearsAgo(3) }, principal(mother));
  createdChildIds.add(res.id);
  return res.id;
}

/**
 * Simulate the us_child_checkin_assign check-in transaction's cooperating lock
 * (DEP-4): take FOR UPDATE on the SAME children row, assert archived_at IS NULL,
 * then insert an `in_care` custody row. Returns 'checked_in' | 'child_archived'.
 * Runs on its OWN connection so it truly races the archive transaction.
 */
async function checkInLikeChildcare(childId: string): Promise<'checked_in' | 'child_archived'> {
  return sql.begin(async (tx) => {
    const rows = await tx`
      select archived_at from public.children where id = ${childId} for update`;
    const archivedAt = rows[0]?.archived_at ?? null;
    if (archivedAt !== null) return 'child_archived';
    // Full valid custody row — the REAL table has NOT NULL mother_id/visit_id/nanuna_id.
    await tx`
      insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
      values (${childId}, ${mother}, ${visit}, ${nanuna}, 'in_care')`;
    return 'checked_in';
  });
}

async function childState(childId: string) {
  const child = await sql`select archived_at from public.children where id = ${childId}`;
  const inCare = await sql`
    select 1 from public.custody_records where child_id = ${childId} and status = 'in_care'`;
  return {
    archived: child[0]!.archived_at !== null,
    inCare: inCare.length > 0,
  };
}

beforeAll(async () => {
  sql = makeSql(6); // needs several concurrent connections for parallel txns
  // Use the REAL migrated custody_records (this story owns it) — never a throwaway
  // table we DROP, which would churn the shared table and break parallel suites.
  await ensureCustodyTable(sql);
  const db = createDbClient();
  svc = new ProfilesService(db, new TenantScopeService(db));
  const email = `race_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  mother = await seedAuthUser(sql, email);
  createdUserIds.add(mother);

  // Real FK targets for the cooperating custody insert: an active nanuna and the
  // mother's open visit. mother_id/visit_id/nanuna_id are NOT NULL on the real table.
  const nanunaEmail = `race_n_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  nanuna = await seedAuthUser(sql, nanunaEmail);
  await sql`update public.users set role = 'nanuna'::user_role where id = ${nanuna}`;
  createdUserIds.add(nanuna);
  const vrows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${mother}, 'open', ${mother}, 0)
    returning id`;
  visit = vrows[0]!.id as string;
  createdVisitIds.add(visit);
}, 60_000);

afterAll(async () => {
  // Clean up OWN ROWS only (never DROP the shared custody_records table).
  if (createdChildIds.size) {
    await sql`delete from public.custody_records where child_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.audit_log where entity = 'children' and entity_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  if (createdVisitIds.size) {
    await sql`delete from public.visits where id in ${sql([...createdVisitIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('archive ∥ check-in golden race (NFR-2 / D-5 / AC-5) — real parallel txns', () => {
  it('race_a child is NEVER both archived and in_care; exactly one path wins (interleaving A)', async () => {
    const id = await newChild();
    // Fire BOTH simultaneously. With the cooperating children FOR UPDATE lock,
    // one acquires the lock first; the other sees the committed decision.
    const [archiveRes, checkInRes] = await Promise.all([
      svc.archiveChild(id, principal(mother)),
      checkInLikeChildcare(id),
    ]);

    const outcomes = [archiveRes.status, checkInRes];
    // exactly one terminal "win" per path; never both succeed.
    const archived = archiveRes.status === 'archived';
    const checkedIn = checkInRes === 'checked_in';
    expect(archived && checkedIn).toBe(false); // the forbidden combination

    // exactly one side won
    expect([archived, checkedIn].filter(Boolean).length).toBe(1);

    // The losing side returns its DEFINED rejection, not an error:
    if (archived) {
      expect(checkInRes).toBe('child_archived');
    } else {
      expect(archiveRes.status).toBe('child_in_care');
    }

    // Ground truth in the DB matches the outcome — never the forbidden pairing.
    const state = await childState(id);
    expect(state.archived && state.inCare).toBe(false);
    expect(state.archived).toBe(archived);
    expect(state.inCare).toBe(checkedIn);

    void outcomes;
  }, 60_000);

  it('race_repeated runs keep the invariant under both interleavings', async () => {
    // Run several races; each new child either ends archived OR in_care, never both.
    for (let i = 0; i < 5; i++) {
      const id = await newChild();
      const [archiveRes, checkInRes] = await Promise.all([
        svc.archiveChild(id, principal(mother)),
        checkInLikeChildcare(id),
      ]);
      const archived = archiveRes.status === 'archived';
      const checkedIn = checkInRes === 'checked_in';
      expect(archived && checkedIn).toBe(false);
      expect([archived, checkedIn].filter(Boolean).length).toBe(1);
      const state = await childState(id);
      expect(state.archived && state.inCare).toBe(false);
    }
  }, 120_000);

  it('race_check-in that wins first blocks the archive with child_in_care', async () => {
    // Bias the race: start check-in slightly ahead so it acquires the children
    // lock and inserts in_care first; archive then observes the in_care record.
    const id = await newChild();
    const checkInP = checkInLikeChildcare(id);
    // tiny head-start; the lock is what guarantees ordering, not the delay.
    await new Promise((r) => setTimeout(r, 5));
    const archiveP = svc.archiveChild(id, principal(mother));
    const [checkInRes, archiveRes] = await Promise.all([checkInP, archiveP]);

    expect(checkInRes).toBe('checked_in');
    expect(archiveRes.status).toBe('child_in_care');
    const state = await childState(id);
    expect(state.inCare).toBe(true);
    expect(state.archived).toBe(false);
  }, 60_000);
});
