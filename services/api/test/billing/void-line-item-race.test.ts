import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { LineItemsService } from '../../src/modules/billing/line-items.service.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_void_line_item [layer=be] — the MANDATORY concurrent double-void golden
// race (tech.md §Test Charter EDGE-4/AC-5, NFR-2). REAL parallel transactions,
// no mocks.
//
// N concurrent void requests for the SAME line item (a double-click, a bus
// fan-out) hit billing at once. The invariant: EXACTLY ONE void takes effect —
// the original voided_at/voided_by/void_reason are preserved, EXACTLY ONE
// line_item.voided audit is written, the total is decremented once, and no caller
// sees a 500 (the losers no-op with voided:false).
//
// The guarantee is the conditional UPDATE ... WHERE voided_at IS NULL (only one
// row-match) serialized behind the visit FOR UPDATE lock — NOT app logic. The
// service uses its OWN Drizzle pool (DB_POOL_MAX) so the N voids truly race. See
// writing-concurrency-tests.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: LineItemsService;
let operator: string;

const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdCatalogIds = new Set<string>();

const principal = (id: string): Principal => ({ userId: id, role: 'reception_admin', motherId: null });

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `voidrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function openVisit(): Promise<string> {
  const mother = await seedUser('m', 'mother');
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${mother}, 'open', ${operator}, 0) returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  return id;
}

async function postCharge(visitId: string, priceGel: number): Promise<string> {
  const rows = await sql`
    insert into public.catalog_items (kind, name, price_gel, active)
    values ('cafe', ${'R ' + Math.random().toString(36).slice(2, 6)}, ${priceGel}, true)
    returning id`;
  const itemId = rows[0]!.id as string;
  createdCatalogIds.add(itemId);
  const dto = await svc.postCharge(visitId, itemId, 1, principal(operator));
  return dto.id;
}

async function voidAuditCount(lineItemId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'line_items' and action = 'line_item.voided' and entity_id = ${lineItemId}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(8);
  const db = createDbClient();
  svc = new LineItemsService(db);
  operator = await seedUser('op', 'reception_admin');
}, 60_000);

afterAll(async () => {
  const vids = [...createdVisitIds];
  if (vids.length) {
    const lis = await sql`select id from public.line_items where visit_id in ${sql(vids)}`;
    const liIds = lis.map((r) => r.id as string);
    if (liIds.length) {
      await sql`delete from public.audit_log where entity = 'line_items' and entity_id in ${sql(liIds)}`;
      await sql`delete from public.line_items where id in ${sql(liIds)}`;
    }
    await sql`delete from public.visits where id in ${sql(vids)}`;
  }
  if (createdCatalogIds.size) {
    await sql`delete from public.catalog_items where id in ${sql([...createdCatalogIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('concurrent double-void golden race (EDGE-4, AC-5) — real parallel txns', () => {
  it('race_N concurrent voids of one item ⇒ exactly one effective void, one audit, no 500', async () => {
    const visit = await openVisit();
    const li = await postCharge(visit, 2500);
    const N = 8;

    const results = await Promise.allSettled(
      Array.from({ length: N }, (_, i) =>
        svc.voidLineItem(li, `reason ${i}`, principal(operator)),
      ),
    );

    // no caller sees a 500: every call resolves.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof svc.voidLineItem>>> =>
        r.status === 'fulfilled',
    );
    // EXACTLY ONE genuine void; the rest are idempotent no-ops.
    expect(fulfilled.filter((r) => r.value.voided).length).toBe(1);
    expect(fulfilled.filter((r) => !r.value.voided).length).toBe(N - 1);

    // the DB is the authority: exactly ONE void audit; the row is voided once.
    expect(await voidAuditCount(li)).toBe(1);
    const rows = await sql`select voided_at, voided_by, void_reason from public.line_items where id = ${li}`;
    expect(rows[0]!.voided_at).not.toBeNull();
    expect(rows[0]!.voided_by).toBe(operator);

    // the winning reason is whichever void landed first; a re-void never overwrote it.
    const winner = fulfilled.find((r) => r.value.voided)!;
    expect(rows[0]!.void_reason).toBe(winner.value.lineItem.voidReason);

    // the total was decremented exactly once (voided item excluded).
    const total = await sql`select total_gel from public.visits where id = ${visit}`;
    expect(Number(total[0]!.total_gel)).toBe(0);
  }, 60_000);
});
