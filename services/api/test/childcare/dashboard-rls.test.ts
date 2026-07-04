import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { ensureCustodyActivityTable } from './ensure-custody-activity-table.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';

// ---------------------------------------------------------------------------
// us_nanuna_dashboard [layer=be] — RLS BACKSTOP (data-layer, the defense-in-depth
// second layer, tech.md RISK-2). Exercises the policies as a real nanuna JWT
// would (asAuthenticated impersonates the `authenticated` role + request.jwt.claims
// so auth.uid()/app_role() resolve), then ALWAYS rolls back. Proves that even a
// forgotten app-layer scope cannot leak across nanunas/tenants, and that a nanuna
// gets NOTHING from the billing tables (AC-5).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdVisitIds = new Set<string>();

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `dashrls_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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
    insert into public.children (mother_id, name, date_of_birth, allergies)
    values (${motherId}, 'RLS Child', ${isoYearsAgo(3)}, 'peanuts')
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

const nanunaClaims = (id: string) => ({
  sub: id,
  role: 'authenticated',
  app_metadata: { role: 'nanuna' },
});

let nanunaA: string;
let nanunaB: string;
let mother: string;
let childOfA: string;
let visit: string;
let custodyA: string;
let activityAId: string;

beforeAll(async () => {
  sql = makeSql(4);
  await ensureCustodyActivityTable(sql);
  nanunaA = await seedUser('na', 'nanuna');
  nanunaB = await seedUser('nb', 'nanuna');
  mother = await seedUser('m', 'mother');
  visit = await openVisit(mother, nanunaA);
  childOfA = await newChild(mother);
  custodyA = await assignInCare(childOfA, mother, visit, nanunaA);
  const rows = await sql`
    insert into public.custody_activity (child_id, custody_id, nanuna_id, note)
    values (${childOfA}, ${custodyA}, ${nanunaA}, 'note by A')
    returning id`;
  activityAId = rows[0]!.id as string;
}, 60_000);

afterAll(async () => {
  if (createdChildIds.size) {
    const ids = [...createdChildIds];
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

describe('custody_records RLS — a nanuna reads ONLY her own in_care rows (AC-1/AC-3)', () => {
  it('rls_nanunaA_reads_her_in_care_custody_row', async () => {
    const ids = await asAuthenticated(sql, nanunaClaims(nanunaA), async (tx) => {
      const rows = await tx`select id from public.custody_records where child_id=${childOfA}`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toContain(custodyA);
  });

  it('rls_nanunaB_cannot_read_nanunaAs_custody_row_even_by_id', async () => {
    // No app-layer WHERE on nanuna_id — relying purely on the RLS backstop.
    const rows = await asAuthenticated(sql, nanunaClaims(nanunaB), async (tx) => {
      return tx`select id from public.custody_records where id=${custodyA}`;
    });
    expect(rows.length).toBe(0); // knowing a valid id is never enough (IDOR-proof)
  });
});

describe('custody_activity RLS — a nanuna reads ONLY her own scoped entries (AC-3)', () => {
  it('rls_nanunaA_reads_her_own_activity_entry', async () => {
    const ids = await asAuthenticated(sql, nanunaClaims(nanunaA), async (tx) => {
      const rows = await tx`select id from public.custody_activity where child_id=${childOfA}`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toContain(activityAId);
  });

  it('rls_nanunaB_cannot_read_nanunaAs_activity_entry_even_by_id', async () => {
    const rows = await asAuthenticated(sql, nanunaClaims(nanunaB), async (tx) => {
      return tx`select id from public.custody_activity where id=${activityAId}`;
    });
    expect(rows.length).toBe(0);
  });

  it('rls_nanunaB_cannot_insert_activity_for_a_child_not_in_her_care', async () => {
    // WITH CHECK denies an insert for a child not currently in nanunaB's care.
    await expect(
      asAuthenticated(sql, nanunaClaims(nanunaB), async (tx) => {
        await tx`insert into public.custody_activity (child_id, custody_id, nanuna_id, note)
                 values (${childOfA}, ${custodyA}, ${nanunaB}, 'sneaky')`;
      }),
    ).rejects.toThrow();
  });
});

describe('AC-5 — a nanuna reads NOTHING from the billing tables', () => {
  it('rls_nanuna_read_of_visits_returns_zero_rows', async () => {
    const rows = await asAuthenticated(sql, nanunaClaims(nanunaA), async (tx) => {
      return tx`select id from public.visits where id=${visit}`;
    });
    expect(rows.length).toBe(0); // no nanuna grant on visits (AC-5)
  });

  it('rls_nanuna_read_of_line_items_returns_zero_rows', async () => {
    const rows = await asAuthenticated(sql, nanunaClaims(nanunaA), async (tx) => {
      return tx`select id from public.line_items limit 1`;
    });
    expect(rows.length).toBe(0); // no nanuna grant on line_items (AC-5)
  });
});
