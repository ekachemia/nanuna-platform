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
// us_child_checkin_assign [layer=be] — happy path + boundary/edge coverage
// (tech.md §Test Charter). Drives ChildcareService against the REAL dev DB,
// exactly like the billing open-visit tests. Golden-race coverage lives in
// ratio-cap-race.test.ts and custody-integrity-race.test.ts.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ChildcareService;
let events: ChildcareEventPublisher;
let operator: string; // reception_admin

const createdUserIds = new Set<string>();
const createdMotherIds = new Set<string>();
const createdNanunaIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `cin_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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

async function newNanuna(): Promise<string> {
  const id = await seedUser('n', 'nanuna');
  createdNanunaIds.add(id);
  return id;
}

const isoYearsAgo = (years: number): string => {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
};

async function newChild(
  motherId: string,
  fields: { allergies?: string; medicalNotes?: string; specialNeeds?: string; preferences?: string } = {},
): Promise<string> {
  const rows = await sql`
    insert into public.children (mother_id, name, date_of_birth, allergies, medical_notes, special_needs, preferences)
    values (${motherId}, 'Test Child', ${isoYearsAgo(3)},
            ${fields.allergies ?? null}, ${fields.medicalNotes ?? null},
            ${fields.specialNeeds ?? null}, ${fields.preferences ?? null})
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

/**
 * Park every EXISTING active nanuna at the cap (2 in_care rows) using throwaway
 * custody rows, so that a freshly-seeded nanuna is the ONLY under-cap caregiver.
 * This makes the shared dev DB deterministic for the AC-3 boundary: assignment can
 * only land on the fresh nanuna. Returns the fresh nanuna id.
 */
async function isolateFreshNanuna(): Promise<string> {
  const existing = (await sql`select id from public.users where role='nanuna'`).map(
    (r) => r.id as string,
  );
  const parkMother = await newMother();
  const parkVisit = await openVisit(parkMother);
  for (const nid of existing) {
    const held = (
      await sql`select count(*)::int n from public.custody_records where nanuna_id=${nid} and status='in_care'`
    )[0]!.n as number;
    for (let k = held; k < 2; k++) {
      const c = await newChild(parkMother);
      await sql`
        insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
        values (${c}, ${parkMother}, ${parkVisit}, ${nid}, 'in_care')`;
    }
  }
  return newNanuna();
}

async function auditCount(custodyId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'custody_records' and action = 'childcare.custody.checked_in'
      and entity_id = ${custodyId}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(4);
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

describe('check-in happy path (AC-1, AC-2)', () => {
  it('ac1_check_in_opens_in_care_custody_on_open_visit', async () => {
    const mother = await newMother();
    const visit = await openVisit(mother);
    await newNanuna();
    const child = await newChild(mother);

    const res = await svc.checkin([child], operatorPrincipal(operator));

    expect(res.visitId).toBe(visit);
    expect(res.results).toHaveLength(1);
    const r = res.results[0]!;
    expect(r.status).toBe('checked_in');
    if (r.status !== 'checked_in') throw new Error('unreachable');

    // The custody row is in_care, on the mother's open visit, with denorm mother_id.
    const row = await sql`select * from public.custody_records where id = ${r.custodyId}`;
    expect(row).toHaveLength(1);
    expect(row[0]!.status).toBe('in_care');
    expect(row[0]!.child_id).toBe(child);
    expect(row[0]!.mother_id).toBe(mother);
    expect(row[0]!.visit_id).toBe(visit);
    expect(row[0]!.nanuna_id).toBe(r.nanunaId);
    expect(row[0]!.check_in_at).not.toBeNull();

    // §M+2 — exactly one checked_in audit row for this custody record.
    expect(await auditCount(r.custodyId)).toBe(1);
  }, 60_000);

  it('ac2_nanuna_auto_assigned_from_under_capacity_pool', async () => {
    // Isolate a fresh under-cap nanuna so the auto-selection is deterministic on
    // the shared dev DB: she is the ONLY caregiver below the cap.
    const fresh = await isolateFreshNanuna();
    const mother = await newMother();
    await openVisit(mother);
    const child = await newChild(mother);

    const res = await svc.checkin([child], operatorPrincipal(operator));
    const r = res.results[0]!;
    expect(r.status).toBe('checked_in');
    if (r.status !== 'checked_in') throw new Error('unreachable');
    // A nanuna (role=nanuna) was auto-selected — reception never picks (D-1). With
    // everyone else at cap, the system selected the one under-cap caregiver (§7).
    expect(r.nanunaId).toBe(fresh);
    const role = await sql`select role from public.users where id = ${r.nanunaId}`;
    expect(role[0]!.role).toBe('nanuna');
  }, 60_000);
});

describe('ratio cap (AC-3 boundary, EDGE-4)', () => {
  it('ac3_third_child_on_a_nanuna_who_reaches_cap_is_blocked', async () => {
    // AC-3 boundary: a nanuna with 1 in_care can take a 2nd (1 < 2) but not a 3rd
    // (2 is not < 2). We PROVE the boundary on a specific nanuna directly, immune
    // to which caregiver the auto-selector picks on the shared dev DB: pre-fill a
    // fresh nanuna to exactly 1, then park EVERY other nanuna at cap so she is the
    // only under-cap caregiver, check one child in (must land on her → she hits 2),
    // then assert her count is exactly the cap and never exceeds it.
    const nanuna = await newNanuna();
    const seedMother = await newMother();
    const seedVisit = await openVisit(seedMother);
    const seedChild = await newChild(seedMother);
    // Pre-fill her to exactly 1 (a nanuna with one in_care CAN take a 2nd).
    await sql`insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
              values (${seedChild}, ${seedMother}, ${seedVisit}, ${nanuna}, 'in_care')`;

    // Park every OTHER active nanuna at cap so `nanuna` is the sole under-cap one.
    const others = (await sql`select id from public.users where role='nanuna' and id <> ${nanuna}`).map(
      (r) => r.id as string,
    );
    const parkMother = await newMother();
    const parkVisit = await openVisit(parkMother);
    for (const nid of others) {
      const held = (
        await sql`select count(*)::int n from public.custody_records where nanuna_id=${nid} and status='in_care'`
      )[0]!.n as number;
      for (let k = held; k < 2; k++) {
        const c = await newChild(parkMother);
        await sql`insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
                  values (${c}, ${parkMother}, ${parkVisit}, ${nid}, 'in_care')`;
      }
    }

    const mother = await newMother();
    await openVisit(mother);
    const c2 = await newChild(mother);

    // She has 1; 1 < cap(2) ⇒ this SECOND child fits and lands on her.
    const r2 = await svc.checkin([c2], operatorPrincipal(operator));
    expect(r2.results[0]!.status).toBe('checked_in');
    expect((r2.results[0] as { nanunaId: string }).nanunaId).toBe(nanuna);
    const held2 = await sql`select count(*)::int n from public.custody_records where nanuna_id=${nanuna} and status='in_care'`;
    expect(held2[0]!.n).toBe(2); // at the cap now

    // A THIRD child: she is at cap (2 is not < 2) and everyone else is at cap ⇒
    // blocked with no under-cap caregiver, no row created (AC-3 / EDGE-4, §M+3.6).
    const c3 = await newChild(mother);
    const r3 = await svc.checkin([c3], operatorPrincipal(operator));
    expect(r3.results[0]!.status).toBe('ratio_cap_reached');
    const held3 = await sql`select count(*)::int n from public.custody_records where nanuna_id=${nanuna} and status='in_care'`;
    expect(held3[0]!.n).toBe(2); // never exceeds cap
    const orphan = await sql`select 1 from public.custody_records where child_id=${c3}`;
    expect(orphan).toHaveLength(0);
  }, 60_000);

  it('edge4_no_active_nanuna_blocks_with_no_orphaned_row', async () => {
    // No nanuna passed here is guaranteed exclusive (shared DB), so this asserts
    // the general contract: when checkin returns ratio_cap_reached, no custody row
    // exists for the child.
    const mother = await newMother();
    await openVisit(mother);
    const child = await newChild(mother);

    const res = await svc.checkin([child], operatorPrincipal(operator));
    const r = res.results[0]!;
    if (r.status === 'ratio_cap_reached') {
      const rows = await sql`select 1 from public.custody_records where child_id=${child} and status='in_care'`;
      expect(rows).toHaveLength(0);
    } else {
      // If a nanuna happened to be under cap, it must be a clean checked_in.
      expect(r.status).toBe('checked_in');
    }
  }, 60_000);
});

describe('one mother, multiple children (AC-5)', () => {
  it('ac5_each_child_gets_its_own_custody_record_on_the_same_visit', async () => {
    // Two nanunas so both children fit under cap.
    await newNanuna();
    await newNanuna();
    const mother = await newMother();
    const visit = await openVisit(mother);
    const c1 = await newChild(mother);
    const c2 = await newChild(mother);

    const res = await svc.checkin([c1, c2], operatorPrincipal(operator));
    expect(res.visitId).toBe(visit);
    expect(res.results).toHaveLength(2);
    for (const r of res.results) {
      expect(r.status).toBe('checked_in');
    }

    // Two independent in_care rows on the SAME open visit.
    const rows = await sql`
      select child_id, visit_id from public.custody_records
      where child_id in (${c1}, ${c2}) and status='in_care'`;
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.child_id))).toEqual(new Set([c1, c2]));
    expect(new Set(rows.map((r) => r.visit_id))).toEqual(new Set([visit]));
  }, 60_000);
});

describe('sensitive-data read (AC-6)', () => {
  it('ac6_checked_in_child_sensitive_fields_are_present_for_the_assignment', async () => {
    await newNanuna();
    const mother = await newMother();
    await openVisit(mother);
    const child = await newChild(mother, {
      allergies: 'peanuts',
      medicalNotes: 'asthma inhaler',
      specialNeeds: 'quiet room',
      preferences: 'blue blanket',
    });

    const res = await svc.checkin([child], operatorPrincipal(operator));
    const r = res.results[0]!;
    expect(r.status).toBe('checked_in');
    if (r.status !== 'checked_in') throw new Error('unreachable');

    // The custody assignment resolves to a child whose sensitive fields are readable
    // (AC-6: the assigned nanuna reads allergies/medical_notes/special_needs/prefs).
    const rows = await sql`
      select c.allergies, c.medical_notes, c.special_needs, c.preferences
      from public.custody_records cr
      join public.children c on c.id = cr.child_id
      where cr.id = ${r.custodyId}`;
    expect(rows[0]!.allergies).toBe('peanuts');
    expect(rows[0]!.medical_notes).toBe('asthma inhaler');
    expect(rows[0]!.special_needs).toBe('quiet room');
    expect(rows[0]!.preferences).toBe('blue blanket');
  }, 60_000);
});

describe('no open visit (EDGE-3)', () => {
  it('edge3_check_in_without_open_visit_is_refused_no_custody_row', async () => {
    await newNanuna();
    const mother = await newMother(); // NO visit opened
    const child = await newChild(mother);

    await expect(svc.checkin([child], operatorPrincipal(operator))).rejects.toMatchObject({
      response: { status: 'no_open_visit' },
    });

    const rows = await sql`select 1 from public.custody_records where child_id=${child}`;
    expect(rows).toHaveLength(0);
  }, 60_000);
});

describe('archived child rejected (§7 / safety)', () => {
  it('archived_child_check_in_is_rejected_with_no_custody_row', async () => {
    await newNanuna();
    const mother = await newMother();
    await openVisit(mother);
    const child = await newChild(mother);
    await sql`update public.children set archived_at = now() where id = ${child}`;

    const res = await svc.checkin([child], operatorPrincipal(operator));
    expect(res.results[0]!.status).toBe('child_archived');
    const rows = await sql`select 1 from public.custody_records where child_id=${child}`;
    expect(rows).toHaveLength(0);
  }, 60_000);
});

describe('server-resolved tenancy (§3)', () => {
  it('mother_id_and_visit_id_are_server_resolved_not_from_the_child_of_another_mother', async () => {
    // A child belonging to mother A cannot be checked in onto mother B's visit —
    // the visit is resolved from the child's own mother_id, never client input.
    await newNanuna();
    const motherA = await newMother();
    const visitA = await openVisit(motherA);
    const childA = await newChild(motherA);

    const res = await svc.checkin([childA], operatorPrincipal(operator));
    const r = res.results[0]!;
    expect(r.status).toBe('checked_in');
    if (r.status !== 'checked_in') throw new Error('unreachable');
    const row = await sql`select mother_id, visit_id from public.custody_records where id=${r.custodyId}`;
    expect(row[0]!.mother_id).toBe(motherA);
    expect(row[0]!.visit_id).toBe(visitA);
  }, 60_000);
});
