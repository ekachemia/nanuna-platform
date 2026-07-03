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
// us_nanuna_dashboard [layer=be] — happy path + boundary/edge coverage
// (tech.md §Test Charter). Drives DashboardService against the REAL dev DB,
// exactly like the check-in tests. RLS-backstop coverage (cross-nanuna /
// cross-tenant leak, AC-5 billing denial) lives in dashboard-rls.test.ts.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: DashboardService;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();

const nanunaPrincipal = (id: string): Principal => ({ userId: id, role: 'nanuna', motherId: null });
const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `dash_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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

async function newChild(
  motherId: string,
  years: number,
  fields: { allergies?: string; medicalNotes?: string; specialNeeds?: string; preferences?: string } = {},
): Promise<string> {
  const rows = await sql`
    insert into public.children (mother_id, name, date_of_birth, allergies, medical_notes, special_needs, preferences)
    values (${motherId}, 'Dash Child', ${isoYearsAgo(years)},
            ${fields.allergies ?? null}, ${fields.medicalNotes ?? null},
            ${fields.specialNeeds ?? null}, ${fields.preferences ?? null})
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

/** Directly open an in_care custody row for (child, nanuna) — the read fixture. */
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

/** Set an existing custody row to released (EDGE-2). */
async function release(custodyId: string): Promise<void> {
  await sql`update public.custody_records set status='released', check_out_at=now() where id=${custodyId}`;
}

async function activityAuditCount(childId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_activity' and action = 'childcare.activity_logged'
      and after->>'childId' = ${childId}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(4);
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

describe('dashboard list — strict assignment scoping (AC-1, EDGE-1, EDGE-4)', () => {
  it('ac1_dashboard_lists_only_her_in_care_children', async () => {
    const nanunaA = await seedUser('na', 'nanuna');
    const nanunaB = await seedUser('nb', 'nanuna');
    const mother = await seedUser('m', 'mother');
    const visit = await openVisit(mother, nanunaA);

    // Two of hers (in_care), one released, one assigned to nanunaB.
    const hers1 = await newChild(mother, 3, { allergies: 'peanuts' });
    const hers2 = await newChild(mother, 5, { medicalNotes: 'inhaler' });
    const releasedChild = await newChild(mother, 2);
    const othersChild = await newChild(mother, 4);
    await assignInCare(hers1, mother, visit, nanunaA);
    await assignInCare(hers2, mother, visit, nanunaA);
    const relCustody = await assignInCare(releasedChild, mother, visit, nanunaA);
    await release(relCustody);
    await assignInCare(othersChild, mother, visit, nanunaB);

    const res = await svc.dashboard(nanunaPrincipal(nanunaA));
    const ids = res.children.map((c) => c.childId).sort();
    expect(ids).toEqual([hers1, hers2].sort());
    // released + other nanuna's child absent.
    expect(ids).not.toContain(releasedChild);
    expect(ids).not.toContain(othersChild);

    // Safety badges reflect the sensitive fields WITHOUT leaking their contents.
    const card1 = res.children.find((c) => c.childId === hers1)!;
    expect(card1.safetyFlags.hasAllergies).toBe(true);
    expect(card1.safetyFlags.hasMedical).toBe(false);
    expect(card1.ageYears).toBe(3);
    expect(card1.inCareSince).toBeTruthy();
    // The list model carries NO sensitive free-text (that is care-card only).
    expect(Object.keys(card1)).not.toContain('allergies');
  }, 60_000);

  it('edge1_no_assignments_returns_empty_list_not_error', async () => {
    const lonely = await seedUser('lonely', 'nanuna');
    const res = await svc.dashboard(nanunaPrincipal(lonely));
    expect(res.children).toEqual([]);
  }, 60_000);

  it('edge4_child_appears_only_on_the_assigned_nanunas_dashboard', async () => {
    const nanunaA = await seedUser('e4a', 'nanuna');
    const nanunaB = await seedUser('e4b', 'nanuna');
    const mother = await seedUser('e4m', 'mother');
    const visit = await openVisit(mother, nanunaA);
    const child = await newChild(mother, 3);
    await assignInCare(child, mother, visit, nanunaA);

    const a = await svc.dashboard(nanunaPrincipal(nanunaA));
    const b = await svc.dashboard(nanunaPrincipal(nanunaB));
    expect(a.children.map((c) => c.childId)).toContain(child);
    expect(b.children.map((c) => c.childId)).not.toContain(child);
  }, 60_000);
});

describe('care card — sensitive data for a held child (AC-2, AC-3, EDGE-2, EDGE-3)', () => {
  it('ac2_care_card_returns_sensitive_fields_for_her_child', async () => {
    const nanuna = await seedUser('c2n', 'nanuna');
    const mother = await seedUser('c2m', 'mother');
    const visit = await openVisit(mother, nanuna);
    const child = await newChild(mother, 4, {
      allergies: 'peanuts',
      medicalNotes: 'asthma inhaler',
      specialNeeds: 'quiet room',
      preferences: 'blue blanket',
    });
    await assignInCare(child, mother, visit, nanuna);

    const card = await svc.careCard(nanunaPrincipal(nanuna), child);
    expect(card.childId).toBe(child);
    expect(card.allergies).toBe('peanuts');
    expect(card.medicalNotes).toBe('asthma inhaler');
    expect(card.specialNeeds).toBe('quiet room');
    expect(card.preferences).toBe('blue blanket');
    expect(card.ageYears).toBe(4);
  }, 60_000);

  it('ac3_idor_care_card_403_for_other_nanunas_child', async () => {
    // Headline IDOR check (EDGE-3): a valid, existing child id assigned to
    // ANOTHER nanuna is denied 403 with NO data — scope is from the session.
    const nanunaA = await seedUser('idA', 'nanuna');
    const nanunaB = await seedUser('idB', 'nanuna');
    const mother = await seedUser('idm', 'mother');
    const visit = await openVisit(mother, nanunaA);
    const child = await newChild(mother, 3, { allergies: 'peanuts' });
    await assignInCare(child, mother, visit, nanunaA);

    await expect(svc.careCard(nanunaPrincipal(nanunaB), child)).rejects.toBeInstanceOf(
      ForbiddenAuthzException,
    );
  }, 60_000);

  it('edge3_idor_care_card_403_for_unknown_child_id', async () => {
    const nanuna = await seedUser('idu', 'nanuna');
    const bogus = crypto.randomUUID();
    await expect(svc.careCard(nanunaPrincipal(nanuna), bogus)).rejects.toBeInstanceOf(
      ForbiddenAuthzException,
    );
  }, 60_000);

  it('edge2_care_card_denied_once_child_is_released', async () => {
    const nanuna = await seedUser('e2n', 'nanuna');
    const mother = await seedUser('e2m', 'mother');
    const visit = await openVisit(mother, nanuna);
    const child = await newChild(mother, 3, { allergies: 'peanuts' });
    const custody = await assignInCare(child, mother, visit, nanuna);

    // Held ⇒ readable.
    const card = await svc.careCard(nanunaPrincipal(nanuna), child);
    expect(card.allergies).toBe('peanuts');

    // Released mid-session ⇒ access to sensitive data ends (EDGE-2).
    await release(custody);
    await expect(svc.careCard(nanunaPrincipal(nanuna), child)).rejects.toBeInstanceOf(
      ForbiddenAuthzException,
    );
  }, 60_000);
});

describe('care activity log (AC-4)', () => {
  it('ac4_log_activity_writes_row_audit_and_appears_in_feed', async () => {
    const nanuna = await seedUser('a4n', 'nanuna');
    const mother = await seedUser('a4m', 'mother');
    const visit = await openVisit(mother, nanuna);
    const child = await newChild(mother, 3);
    await assignInCare(child, mother, visit, nanuna);

    const entry = await svc.logActivity(nanunaPrincipal(nanuna), { childId: child, note: 'Ate lunch well' });
    expect(entry.childId).toBe(child);
    expect(entry.nanunaId).toBe(nanuna);
    expect(entry.note).toBe('Ate lunch well');
    expect(entry.createdAt).toBeTruthy();

    // Row against her id + timestamp.
    const rows = await sql`select * from public.custody_activity where id=${entry.id}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.nanuna_id).toBe(nanuna);
    expect(rows[0]!.note).toBe('Ate lunch well');

    // §M+2 — exactly one activity_logged audit row for this child.
    expect(await activityAuditCount(child)).toBe(1);

    // Appears in her recent-entries feed (scoped).
    const feed = await svc.activityFeed(nanunaPrincipal(nanuna), child);
    expect(feed.entries.map((e) => e.id)).toContain(entry.id);
  }, 60_000);

  it('ac4_activity_on_a_child_not_in_her_care_is_forbidden_no_row', async () => {
    const nanunaA = await seedUser('a4xa', 'nanuna');
    const nanunaB = await seedUser('a4xb', 'nanuna');
    const mother = await seedUser('a4xm', 'mother');
    const visit = await openVisit(mother, nanunaA);
    const child = await newChild(mother, 3);
    await assignInCare(child, mother, visit, nanunaA);

    // nanunaB tries to log against A's child ⇒ 403, no row (same scoped predicate).
    await expect(
      svc.logActivity(nanunaPrincipal(nanunaB), { childId: child, note: 'sneaky' }),
    ).rejects.toBeInstanceOf(ForbiddenAuthzException);
    const rows = await sql`select 1 from public.custody_activity where child_id=${child} and nanuna_id=${nanunaB}`;
    expect(rows).toHaveLength(0);
  }, 60_000);

  it('edge2_activity_denied_once_child_is_released', async () => {
    const nanuna = await seedUser('a4rn', 'nanuna');
    const mother = await seedUser('a4rm', 'mother');
    const visit = await openVisit(mother, nanuna);
    const child = await newChild(mother, 3);
    const custody = await assignInCare(child, mother, visit, nanuna);
    await release(custody);

    await expect(
      svc.logActivity(nanunaPrincipal(nanuna), { childId: child, note: 'too late' }),
    ).rejects.toBeInstanceOf(ForbiddenAuthzException);
  }, 60_000);
});

describe('role scoping — dashboard is nanuna-only at the service (AC-5 support)', () => {
  it('a_non_nanuna_principal_is_forbidden_at_the_service_backstop', async () => {
    // The controller RolesGuard is the primary role boundary (nanuna-only); the
    // service ALSO fails closed for any non-nanuna principal — a mother/other role
    // has no care scope, so her id can never match a nanuna_id (defense in depth).
    const mother = await seedUser('mm', 'mother');
    await expect(svc.dashboard(motherPrincipal(mother))).rejects.toBeInstanceOf(
      ForbiddenAuthzException,
    );
  }, 60_000);
});
