import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { makeTestUser, deleteAllTestUsers, type TestUser } from '../helpers/supabase-test-users.js';

// ---------------------------------------------------------------------------
// us_open_visit [layer=be] — RLS backstop on public.visits (0009 / tech.md threat
// model). VERIFY-ENGINE-ADDED coverage: the app guard authorizes OPEN to
// reception_admin/admin, but the visit is money — the tab everything is charged
// to — so the DATA layer must independently prove a mother cannot read another
// mother's tab (threat model: "Mother reads/opens another mother's tab", IDOR;
// AC-4 tenancy). Every sibling tenant table (children, services) has this
// backstop test; the be build shipped without one for visits — this fills it.
//
// asAuthenticated() impersonates the `authenticated` role with real JWT claims
// and ALWAYS rolls back, so the shared dev DB is left untouched. Rows are seeded
// via the service-role connection (bypasses RLS) and removed in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let motherA: TestUser;
let motherB: TestUser;
let operator: TestUser;
let visitA: string;
let visitB: string;

const seededVisitIds: string[] = [];

const claimsFor = (u: TestUser) => ({
  sub: u.id,
  role: 'authenticated',
  app_metadata: { role: u.role },
});

async function seedOpenVisit(motherId: string, openedBy: string): Promise<string> {
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${motherId}, 'open', ${openedBy}, 0)
    returning id`;
  const id = rows[0]!.id as string;
  seededVisitIds.push(id);
  return id;
}

beforeAll(async () => {
  sql = makeSql(4);
  [motherA, motherB, operator] = await Promise.all([
    makeTestUser('mother'),
    makeTestUser('mother'),
    makeTestUser('reception_admin'),
  ]);
  visitA = await seedOpenVisit(motherA.id, operator.id);
  visitB = await seedOpenVisit(motherB.id, operator.id);
}, 60_000);

afterAll(async () => {
  if (seededVisitIds.length) {
    await sql`delete from public.audit_log where entity = 'visits' and entity_id in ${sql(seededVisitIds)}`;
    await sql`delete from public.visits where id in ${sql(seededVisitIds)}`;
  }
  await deleteAllTestUsers();
  await sql.end();
}, 60_000);

describe('RLS backstop on public.visits — cross-tenant read denied (threat model, AC-4)', () => {
  it('rls_motherA un-scoped SELECT * returns ONLY her own visit (no app-layer WHERE)', async () => {
    const ids = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      const rows = await tx`select id from public.visits`; // deliberately no WHERE
      return rows.map((r) => r.id as string);
    });
    expect(ids).toEqual([visitA]);
    expect(ids).not.toContain(visitB);
  });

  it('rls_motherA by-id fetch for motherB’s visit returns zero rows (a valid id is never enough)', async () => {
    const rows = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      return tx`select id, mother_id, total_gel from public.visits where id = ${visitB}`;
    });
    expect(rows.length).toBe(0); // RLS denies the cross-tenant tab read (IDOR)
  });

  it('rls_motherA cannot widen by listing both ids', async () => {
    const rows = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      return tx`select id from public.visits where id in (${visitA}, ${visitB})`;
    });
    expect(rows.map((r) => r.id)).toEqual([visitA]);
  });

  it('rls_an operator (reception_admin) MAY read across mothers per the operator-read policy', async () => {
    const count = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`select id from public.visits where id in (${visitA}, ${visitB})`;
      return rows.length;
    });
    expect(count).toBe(2);
  });

  it('rls_a mother has NO insert policy — she cannot open a visit at the data layer either (AC-4)', async () => {
    // The guard blocks a mother at the app boundary; there is deliberately no
    // client INSERT policy on visits, so a leaked mother token is also denied by
    // the data layer (defence in depth, threat model).
    await expect(
      asAuthenticated(sql, claimsFor(motherA), async (tx) => {
        await tx`insert into public.visits (mother_id, status, opened_by, total_gel)
                 values (${motherA.id}, 'open', ${motherA.id}, 0)`;
      }),
    ).rejects.toThrow();
  });
});
