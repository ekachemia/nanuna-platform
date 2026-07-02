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
// us_reception_manage_child [layer=be] — MANDATORY desk archive ∥ check-in
// golden race (tech.md §Test Charter / D-6; carry-through us_edit_child_profile
// D-5). REAL parallel transactions, no mocks.
//
// The desk is the LIKELIEST race site: an OPERATOR archive of a child racing a
// concurrent check-in during arrival. The invariant: a child can NEVER be both
// `archived_at` set AND holding an open `in_care` custody record — exactly one
// of {operator-archive, check-in} wins.
//
// SERIALIZATION CONTRACT (D-6 — the cooperating lock): both paths take
//   SELECT ... FROM public.children WHERE id=:child FOR UPDATE
// on the SAME children row. The operator archive (archiveChildAsOperator) reuses
// the corrected guard verbatim; check-in (us_child_checkin_assign, simulated
// here) takes the same children lock and asserts archived_at IS NULL before
// inserting its custody row.
//
// FORWARD-COMPATIBILITY: public.custody_records is owned by the CHILDCARE epic
// and does not exist yet. To exercise the guard's ACTIVE path + the cooperating
// check-in, this test stands up a THROWAWAY fixture table with just the columns
// the guard reads, then DROPs it in afterAll. It does NOT create the real
// childcare migration — that is childcare's.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ProfilesService;
let operator: string; // reception_admin
let mother: string; // role='mother' — the child's owner
let nanuna: string; // real FK target for the cooperating custody insert
let visit: string; // the mother's open visit — visit_id FK target
const createdChildIds = new Set<string>();
const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

const isoYearsAgo = (years: number): string => {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
};

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `recrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

/** A child created by the operator on the target mother's behalf. */
async function newChild(): Promise<string> {
  const res = await svc.createChildOnBehalf(
    { name: 'Race', dateOfBirth: isoYearsAgo(3), motherId: mother },
    operatorPrincipal(operator),
  );
  createdChildIds.add(res.id);
  return res.id;
}

/**
 * Simulate the us_child_checkin_assign check-in transaction's cooperating lock:
 * FOR UPDATE on the SAME children row, assert archived_at IS NULL, then insert an
 * `in_care` custody row. Runs on its OWN connection so it truly races the archive.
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
  return { archived: child[0]!.archived_at !== null, inCare: inCare.length > 0 };
}

beforeAll(async () => {
  sql = makeSql(6); // several concurrent connections for parallel txns
  // Use the REAL migrated custody_records (this story owns it) — never a throwaway
  // table we DROP, which would churn the shared table and break parallel suites.
  await ensureCustodyTable(sql);
  const db = createDbClient();
  svc = new ProfilesService(db, new TenantScopeService(db));
  [operator, mother] = await Promise.all([seedUser('op', 'reception_admin'), seedUser('m', 'mother')]);

  // Real FK targets for the cooperating custody insert: an active nanuna and the
  // mother's open visit. mother_id/visit_id/nanuna_id are NOT NULL on the real table.
  nanuna = await seedUser('n', 'nanuna');
  const vrows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${mother}, 'open', ${operator}, 0)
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

describe('desk archive ∥ check-in golden race (D-6 / AC-5) — real parallel txns', () => {
  it('race_operator-archive ∥ check-in: a child is NEVER both archived and in_care (interleaving A)', async () => {
    const id = await newChild();
    const [archiveRes, checkInRes] = await Promise.all([
      svc.archiveChildAsOperator(id, operatorPrincipal(operator)),
      checkInLikeChildcare(id),
    ]);

    const archived = archiveRes.status === 'archived';
    const checkedIn = checkInRes === 'checked_in';
    expect(archived && checkedIn).toBe(false); // the forbidden combination
    expect([archived, checkedIn].filter(Boolean).length).toBe(1); // exactly one won

    if (archived) {
      expect(checkInRes).toBe('child_archived');
    } else {
      expect(archiveRes.status).toBe('child_in_care');
    }

    const state = await childState(id);
    expect(state.archived && state.inCare).toBe(false);
    expect(state.archived).toBe(archived);
    expect(state.inCare).toBe(checkedIn);
  }, 60_000);

  it('race_repeated desk runs keep the invariant under both interleavings', async () => {
    for (let i = 0; i < 5; i++) {
      const id = await newChild();
      const [archiveRes, checkInRes] = await Promise.all([
        svc.archiveChildAsOperator(id, operatorPrincipal(operator)),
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

  it('race_check-in that wins first blocks the operator archive with child_in_care', async () => {
    const id = await newChild();
    const checkInP = checkInLikeChildcare(id);
    await new Promise((r) => setTimeout(r, 5)); // tiny head-start; the LOCK guarantees ordering
    const archiveP = svc.archiveChildAsOperator(id, operatorPrincipal(operator));
    const [checkInRes, archiveRes] = await Promise.all([checkInP, archiveP]);

    expect(checkInRes).toBe('checked_in');
    expect(archiveRes.status).toBe('child_in_care');
    const state = await childState(id);
    expect(state.inCare).toBe(true);
    expect(state.archived).toBe(false);
  }, 60_000);
});
