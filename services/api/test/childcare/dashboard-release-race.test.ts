import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { ensureCustodyActivityTable } from './ensure-custody-activity-table.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { DashboardService } from '../../src/modules/childcare/dashboard.service.js';
import { ForbiddenAuthzException } from '../../src/modules/identity/auth/index.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_nanuna_dashboard [layer=be] — cancel-vs-commit golden race
// (release-vs-log-activity). REAL parallel transactions against the live dev DB.
//
// Two actors can hit the SAME custody assignment at once: the Nanuna logging a
// care note (logActivity) and reception releasing the child (status → released).
// tech.md's logActivity holds the assignment with `FOR NO KEY UPDATE` so a
// concurrent release cannot slip the in_care row out from under the audited
// insert. The invariant we assert (EDGE-2 under contention):
//
//   An activity row is written ONLY if, at insert time, the child was still in
//   this Nanuna's care. There is never an activity logged against an assignment
//   that had already been released — i.e. no "logged after release" leak, and no
//   unaudited note (the audit row is written in the SAME tx as the insert).
//
// Because the two operations race, EITHER outcome is legal: the note lands (it
// won the row lock before release committed) OR it is denied 403 (release won).
// What must NEVER happen is a note that succeeds AND whose custody was released
// before the note's own transaction observed in_care — that would be the race
// bug. We drive both concurrently over the service's own pool (DB_POOL_MAX) and
// assert consistency across repeated attempts.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: DashboardService;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();

const nanunaPrincipal = (id: string): Principal => ({ userId: id, role: 'nanuna', motherId: null });

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `dashrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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

async function openVisit(motherId: string, opener: string): Promise<string> {
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${motherId}, 'open', ${opener}, 0)
    returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  return id;
}

async function assignInCare(
  childId: string,
  motherId: string,
  visitId: string,
  nanunaId: string,
): Promise<string> {
  const rows = await sql`
    insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
    values (${childId}, ${motherId}, ${visitId}, ${nanunaId}, 'in_care')
    returning id`;
  return rows[0]!.id as string;
}

/** Release the assignment in its OWN transaction — the competing actor. */
async function releaseTx(custodyId: string): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`update public.custody_records
             set status='released', check_out_at=now()
             where id=${custodyId} and status='in_care'`;
  });
}

beforeAll(async () => {
  sql = makeSql(8);
  await ensureCustodyActivityTable(sql);
  svc = new DashboardService(createDbClient());
}, 60_000);

afterAll(async () => {
  if (createdChildIds.size) {
    const ids = [...createdChildIds];
    await sql`delete from public.audit_log where entity = 'custody_activity'
              and after->>'childId' in ${sql(ids)}`;
    await sql`delete from public.custody_activity where child_id in ${sql(ids)}`;
    await sql`delete from public.custody_records where child_id in ${sql(ids)}`;
    await sql`delete from public.children where id in ${sql(ids)}`;
  }
  if (createdVisitIds.size) {
    await sql`delete from public.visits where id in ${sql([...createdVisitIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('release-vs-log-activity race (EDGE-2 under contention)', () => {
  it('race_activity_never_logged_against_an_already_released_assignment', async () => {
    // Repeat the race several times to shake out the interleaving. Each round uses
    // a fresh child+assignment so rounds don't interfere.
    const ROUNDS = 8;
    for (let r = 0; r < ROUNDS; r++) {
      const nanuna = await seedUser(`r${r}n`, 'nanuna');
      const mother = await seedUser(`r${r}m`, 'mother');
      const visit = await openVisit(mother, nanuna);
      const child = await newChild(mother);
      const custody = await assignInCare(child, mother, visit, nanuna);

      // Fire the note and the release SIMULTANEOUSLY (not awaited serially).
      const [logResult, releaseResult] = await Promise.allSettled([
        svc.logActivity(nanunaPrincipal(nanuna), { childId: child, note: `round ${r}` }),
        releaseTx(custody),
      ]);

      // The release always applies (idempotent guarded update).
      expect(releaseResult.status).toBe('fulfilled');

      // Final custody state after the race.
      const finalRows = await sql`select status from public.custody_records where id=${custody}`;
      const finalStatus = finalRows[0]!.status as string;
      expect(finalStatus).toBe('released');

      // How many activity rows were written for this child under this nanuna?
      const acts = await sql`
        select id from public.custody_activity
        where child_id=${child} and nanuna_id=${nanuna}`;

      if (logResult.status === 'fulfilled') {
        // The note won the row lock BEFORE release committed ⇒ exactly one row,
        // and it was inserted while the assignment was still in_care. Its audit
        // row exists too (written in the SAME tx — no unaudited note).
        expect(acts).toHaveLength(1);
        const auditRows = await sql`
          select 1 from public.audit_log
          where entity='custody_activity' and action='childcare.activity_logged'
            and entity_id=${acts[0]!.id}`;
        expect(auditRows).toHaveLength(1);
      } else {
        // The note lost the race ⇒ denied 403 (child no longer in her care), and
        // CRITICALLY no activity row and no audit row leaked in.
        expect(logResult.reason).toBeInstanceOf(ForbiddenAuthzException);
        expect(acts).toHaveLength(0);
      }
    }
  }, 120_000);

  it('race_after_release_a_subsequent_log_is_always_denied', async () => {
    // Once release has committed, a fresh log attempt is unconditionally denied —
    // the deterministic tail of EDGE-2 (no lingering access window).
    const nanuna = await seedUser('tailn', 'nanuna');
    const mother = await seedUser('tailm', 'mother');
    const visit = await openVisit(mother, nanuna);
    const child = await newChild(mother);
    const custody = await assignInCare(child, mother, visit, nanuna);

    await releaseTx(custody);

    await expect(
      svc.logActivity(nanunaPrincipal(nanuna), { childId: child, note: 'after release' }),
    ).rejects.toBeInstanceOf(ForbiddenAuthzException);
    const acts = await sql`
      select id from public.custody_activity where child_id=${child} and nanuna_id=${nanuna}`;
    expect(acts).toHaveLength(0);
  }, 60_000);
});
