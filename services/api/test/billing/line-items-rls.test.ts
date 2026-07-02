import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { makeTestUser, deleteAllTestUsers, type TestUser } from '../helpers/supabase-test-users.js';

// ---------------------------------------------------------------------------
// us_post_charges [layer=be] — RLS backstop on public.line_items (0014 / tech.md
// threat model, AC-4). The app guard authorizes the POST to reception_admin/admin,
// but a line item is MONEY on the tab, so the DATA layer must independently prove:
//   - a mother may READ line items on HER OWN visit only;
//   - a mother CANNOT read another mother's tab line items (IDOR, threat model);
//   - an operator MAY read across mothers;
//   - a mother has NO client write policy — she cannot post a charge at the data
//     layer either (defence in depth; posting is a service-role action).
//
// asAuthenticated() impersonates the `authenticated` role with real JWT claims and
// ALWAYS rolls back, so the shared dev DB is left untouched. Rows are seeded via
// the service-role connection (bypasses RLS) and removed in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let motherA: TestUser;
let motherB: TestUser;
let operator: TestUser;
let visitA: string;
let visitB: string;
let lineA: string;
let lineB: string;

const seededVisitIds: string[] = [];
const seededLineIds: string[] = [];

const claimsFor = (u: TestUser) => ({
  sub: u.id,
  role: 'authenticated',
  app_metadata: { role: u.role },
});

async function seedOpenVisit(motherId: string, openedBy: string): Promise<string> {
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${motherId}, 'open', ${openedBy}, 0) returning id`;
  const id = rows[0]!.id as string;
  seededVisitIds.push(id);
  return id;
}

async function seedLineItem(visitId: string): Promise<string> {
  const rows = await sql`
    insert into public.line_items (visit_id, type, source_ref, description, quantity, amount_gel)
    values (${visitId}, 'cafe', ${crypto.randomUUID()}, 'RLS Seed Coffee', 1, 800)
    returning id`;
  const id = rows[0]!.id as string;
  seededLineIds.push(id);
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
  lineA = await seedLineItem(visitA);
  lineB = await seedLineItem(visitB);
}, 60_000);

afterAll(async () => {
  if (seededLineIds.length) {
    await sql`delete from public.line_items where id in ${sql(seededLineIds)}`;
  }
  if (seededVisitIds.length) {
    await sql`delete from public.visits where id in ${sql(seededVisitIds)}`;
  }
  await deleteAllTestUsers();
  await sql.end();
}, 60_000);

describe('RLS backstop on public.line_items — cross-tenant tab read denied (threat model, AC-4)', () => {
  it('rls_motherA un-scoped SELECT returns ONLY her own visit line items (no app WHERE)', async () => {
    const ids = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      const rows = await tx`select id from public.line_items`; // deliberately no WHERE
      return rows.map((r) => r.id as string);
    });
    expect(ids).toContain(lineA);
    expect(ids).not.toContain(lineB);
  });

  it('rls_motherA by-id fetch for motherB’s line item returns zero rows (a valid id is never enough)', async () => {
    const rows = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      return tx`select id, amount_gel from public.line_items where id = ${lineB}`;
    });
    expect(rows.length).toBe(0); // RLS denies the cross-tenant tab read (IDOR)
  });

  it('rls_an operator (reception_admin) MAY read across mothers per the operator-read policy', async () => {
    const count = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`select id from public.line_items where id in (${lineA}, ${lineB})`;
      return rows.length;
    });
    expect(count).toBe(2);
  });

  it('rls_a mother has NO insert policy — she cannot post a charge at the data layer either (AC-4)', async () => {
    await expect(
      asAuthenticated(sql, claimsFor(motherA), async (tx) => {
        await tx`insert into public.line_items (visit_id, type, description, quantity, amount_gel)
                 values (${visitA}, 'cafe', 'Forged charge', 1, 1)`;
      }),
    ).rejects.toThrow();
  });

  it('rls_a mother cannot UPDATE (e.g. void) a line item — zero rows (RLS USING hides it)', async () => {
    const affected = await asAuthenticated(sql, claimsFor(motherA), async (tx) => {
      const rows = await tx`update public.line_items set amount_gel = 1 where id = ${lineA} returning id`;
      return rows.length;
    });
    expect(affected).toBe(0);
  });
});
