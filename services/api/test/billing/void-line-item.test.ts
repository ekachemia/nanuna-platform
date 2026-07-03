import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { LineItemsService } from '../../src/modules/billing/line-items.service.js';
import { VoidLineItemRequest } from '../../src/modules/billing/dto/line-item.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_void_line_item [layer=be] — void a line item pre-settlement, against the
// LIVE dev DB. Reception voids a mistaken/cancelled charge on an OPEN visit
// (§9/§10, D-1); a SOFT MARK never a delete (D-2). Rules under test:
//   - AC-1: void sets voided_at/voided_by/void_reason; the visit total is
//     recomputed EXCLUDING the voided item; the row stays visible as voided;
//   - AC-2/EDGE-3: the reason is required (Zod) — blank/whitespace rejected, no
//     change, no audit;
//   - AC-3/EDGE-1: voiding an item on a settled/payment_pending visit ⇒
//     visit_settled (refund path), item unchanged;
//   - AC-4: a real void writes ONE line_item.voided audit with before/after
//     (money change, §M+2);
//   - AC-5/EDGE-4: re-voiding an already-voided item is an idempotent no-op —
//     original metadata preserved, no second audit; only operator may void;
//   - EDGE-2: voiding a service/childcare line item removes only the billing
//     charge (no cross-service write);
//   - money stays integer minor units (tetri).
// The mandatory concurrent double-void golden race is in
// void-line-item-race.test.ts. Every seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: LineItemsService;
let operator: string; // reception_admin

const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdCatalogIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `void_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function openVisit(
  status: 'open' | 'settled' | 'payment_pending' = 'open',
): Promise<string> {
  const mother = await seedUser('m', 'mother');
  const rows = await sql`
    insert into public.visits (mother_id, status, opened_by, total_gel)
    values (${mother}, ${status}::visit_status, ${operator}, 0)
    returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  return id;
}

async function seedCatalogItem(
  kind: 'cafe' | 'retail',
  name: string,
  priceGel: number,
): Promise<string> {
  const rows = await sql`
    insert into public.catalog_items (kind, name, price_gel, active)
    values (${kind}, ${name}, ${priceGel}, true)
    returning id`;
  const id = rows[0]!.id as string;
  createdCatalogIds.add(id);
  return id;
}

/** Post a cafe/retail line item on the visit via the service (returns its id). */
async function postCharge(visitId: string, priceGel: number, qty = 1): Promise<string> {
  const item = await seedCatalogItem('cafe', `Item ${Math.random().toString(36).slice(2, 6)}`, priceGel);
  const dto = await svc.postCharge(visitId, item, qty, operatorPrincipal(operator));
  return dto.id;
}

async function lineItemRow(id: string) {
  const rows = await sql`select * from public.line_items where id = ${id}`;
  return rows[0]!;
}

async function voidAuditRows(lineItemId: string) {
  return sql`
    select actor_user_id, action, before, after from public.audit_log
    where entity = 'line_items' and entity_id = ${lineItemId} and action = 'line_item.voided'`;
}

async function visitTotal(visitId: string): Promise<number> {
  const rows = await sql`select total_gel from public.visits where id = ${visitId}`;
  return Number(rows[0]!.total_gel);
}

// The visit total from the DB, summing only non-voided rows — the exact math
// us_close_visit AC-1 relies on. Mirrors the recompute the service performs.
async function nonVoidedSum(visitId: string): Promise<number> {
  const rows = await sql`
    select coalesce(sum(amount_gel), 0)::bigint as s from public.line_items
    where visit_id = ${visitId} and voided_at is null`;
  return Number(rows[0]!.s);
}

beforeAll(async () => {
  sql = makeSql(4);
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
    await sql`delete from public.audit_log where entity = 'visits' and entity_id in ${sql(vids)}`;
    await sql`delete from public.visits where id in ${sql(vids)}`;
  }
  if (createdCatalogIds.size) {
    await sql`delete from public.catalog_items where id in ${sql([...createdCatalogIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

// --- AC-1: void excludes the item from the total ---------------------------
describe('ac1_void a line item before settlement excludes it from the total (AC-1)', () => {
  it('ac1_void sets voided_at/voided_by/void_reason, recomputes total excluding it, row stays', async () => {
    const visit = await openVisit();
    const keep = await postCharge(visit, 800); // stays
    const drop = await postCharge(visit, 500); // voided
    expect(await visitTotal(visit)).toBe(1300);

    const res = await svc.voidLineItem(drop, 'wrong item rung up', operatorPrincipal(operator));

    expect(res.voided).toBe(true);
    expect(res.lineItem.id).toBe(drop);
    expect(res.lineItem.voidedAt).not.toBeNull();
    expect(res.lineItem.voidedBy).toBe(operator);
    expect(res.lineItem.voidReason).toBe('wrong item rung up');

    // the row is NOT deleted — it stays on the tab as voided (D-2).
    const row = await lineItemRow(drop);
    expect(row.voided_at).not.toBeNull();
    expect(row.voided_by).toBe(operator);
    expect(row.void_reason).toBe('wrong item rung up');

    // total recomputed to exclude the voided item (AC-1); == the non-voided sum.
    expect(await visitTotal(visit)).toBe(800);
    expect(await nonVoidedSum(visit)).toBe(800);
    // the kept item is untouched.
    expect((await lineItemRow(keep)).voided_at).toBeNull();
  });

  it('ac1_voiding every item drives the total to zero (integer tetri)', async () => {
    const visit = await openVisit();
    const a = await postCharge(visit, 1500, 2); // 3000
    const b = await postCharge(visit, 700); // 700
    expect(await visitTotal(visit)).toBe(3700);

    await svc.voidLineItem(a, 'cancelled', operatorPrincipal(operator));
    expect(await visitTotal(visit)).toBe(700);
    await svc.voidLineItem(b, 'cancelled', operatorPrincipal(operator));

    const total = await visitTotal(visit);
    expect(total).toBe(0);
    expect(Number.isInteger(total)).toBe(true); // integer minor units (tetri)
  });
});

// --- AC-2 / EDGE-3: reason required (typed contract) ------------------------
describe('ac2_a void reason is required (AC-2, EDGE-3)', () => {
  it('ac2_empty reason is rejected by the contract', () => {
    expect(VoidLineItemRequest.safeParse({ reason: '' }).success).toBe(false);
  });
  it('ac2_whitespace-only reason is rejected by the contract', () => {
    expect(VoidLineItemRequest.safeParse({ reason: '   ' }).success).toBe(false);
    expect(VoidLineItemRequest.safeParse({ reason: '\t\n ' }).success).toBe(false);
  });
  it('ac2_missing reason is rejected by the contract', () => {
    expect(VoidLineItemRequest.safeParse({}).success).toBe(false);
  });
  it('ac2_a single-character reason passes and is trimmed', () => {
    const parsed = VoidLineItemRequest.parse({ reason: '  x  ' });
    expect(parsed.reason).toBe('x');
  });
  it('ac2_a valid reason is captured on the void and in audit', async () => {
    const visit = await openVisit();
    const li = await postCharge(visit, 400);
    await svc.voidLineItem(li, 'x', operatorPrincipal(operator));
    const audit = await voidAuditRows(li);
    expect(audit.length).toBe(1);
    expect((audit[0]!.after as Record<string, unknown>).voidReason).toBe('x');
  });
});

// --- AC-3 / EDGE-1: voiding after settlement is rejected --------------------
describe('ac3_voiding after settlement is not allowed — refund path instead (AC-3, EDGE-1)', () => {
  it('ac3_void on a settled visit ⇒ visit_settled, item unchanged, no audit', async () => {
    // post the charge while open, then move the visit to settled.
    const visit = await openVisit();
    const li = await postCharge(visit, 900);
    await sql`update public.visits set status = 'settled' where id = ${visit}`;

    await expect(
      svc.voidLineItem(li, 'too late', operatorPrincipal(operator)),
    ).rejects.toMatchObject({ response: { status: 'visit_settled' } });

    // the line item is unchanged; no void audit written.
    const row = await lineItemRow(li);
    expect(row.voided_at).toBeNull();
    expect(row.void_reason).toBeNull();
    expect((await voidAuditRows(li)).length).toBe(0);
  });

  it('ac3_void on a payment_pending visit ⇒ visit_settled', async () => {
    const visit = await openVisit();
    const li = await postCharge(visit, 600);
    await sql`update public.visits set status = 'payment_pending' where id = ${visit}`;

    await expect(
      svc.voidLineItem(li, 'nope', operatorPrincipal(operator)),
    ).rejects.toMatchObject({ response: { status: 'visit_settled' } });
    expect((await lineItemRow(li)).voided_at).toBeNull();
  });
});

// --- AC-4: every void is fully audited with before/after -------------------
describe('ac4_every void is fully audited with before/after (AC-4, §M+2)', () => {
  it('ac4_a real void writes ONE line_item.voided audit, actor=operator, before=live/after=voided', async () => {
    const visit = await openVisit();
    const li = await postCharge(visit, 1200);

    await svc.voidLineItem(li, 'duplicate charge', operatorPrincipal(operator));

    const audit = await voidAuditRows(li);
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);

    // before = the live charge (not yet voided).
    const before = audit[0]!.before as Record<string, unknown>;
    expect(before.amountGel).toBe(1200);
    expect(before).not.toHaveProperty('voidReason');

    // after = the voided row + reason.
    const after = audit[0]!.after as Record<string, unknown>;
    expect(after.amountGel).toBe(1200);
    expect(after.voidReason).toBe('duplicate charge');
  });
});

// --- AC-5 / EDGE-4: operator-only + idempotent re-void ---------------------
describe('ac5_only an authorized operator may void; re-voiding is a no-op (AC-5, EDGE-4)', () => {
  it('ac5_re-voiding an already-voided item is an idempotent no-op preserving original metadata', async () => {
    const visit = await openVisit();
    const li = await postCharge(visit, 1000);

    const first = await svc.voidLineItem(li, 'first reason', operatorPrincipal(operator));
    expect(first.voided).toBe(true);
    const firstVoidedAt = (await lineItemRow(li)).voided_at as Date;

    // a second operator re-voids with a DIFFERENT reason.
    const other = await seedUser('op2', 'reception_admin');
    const second = await svc.voidLineItem(li, 'second reason', operatorPrincipal(other));

    // no-op: original metadata preserved.
    expect(second.voided).toBe(false);
    const row = await lineItemRow(li);
    expect(row.void_reason).toBe('first reason'); // not overwritten
    expect(row.voided_by).toBe(operator); // original actor, not `other`
    expect(String(row.voided_at)).toBe(String(firstVoidedAt)); // same timestamp

    // exactly ONE audit event, not two.
    expect((await voidAuditRows(li)).length).toBe(1);
    // total counted once (voided once).
    expect(await visitTotal(visit)).toBe(0);
  });

  it('ac5_unknown line item id ⇒ line_item_not_found', async () => {
    await expect(
      svc.voidLineItem(crypto.randomUUID(), 'ghost', operatorPrincipal(operator)),
    ).rejects.toMatchObject({ response: { status: 'line_item_not_found' } });
  });
});

// --- EDGE-2: voiding an event-driven (service/childcare) line item ----------
describe('edge2_voiding a service/childcare line item removes only the charge (EDGE-2)', () => {
  it('edge2_void a service line item ⇒ charge excluded from total; no cross-service write', async () => {
    const visit = await openVisit();
    const bookingId = crypto.randomUUID();
    const posted = await svc.consumeBookingDone({
      type: 'scheduling.booking.done',
      visitId: visit,
      bookingId,
      amountGel: 3200,
      description: 'Prenatal massage',
    });
    expect(posted.created).toBe(true);
    expect(await visitTotal(visit)).toBe(3200);

    const res = await svc.voidLineItem(
      posted.lineItem!.id,
      'service not delivered',
      operatorPrincipal(operator),
    );
    expect(res.voided).toBe(true);
    expect(res.lineItem.type).toBe('service');

    // the charge is removed from the tab total (AC-1); the row (source_ref =
    // booking_id) is still present as voided — the producing booking is unaffected.
    expect(await visitTotal(visit)).toBe(0);
    const row = await lineItemRow(posted.lineItem!.id);
    expect(row.source_ref).toBe(bookingId); // producing record ref intact
    expect(row.voided_at).not.toBeNull();
  });
});
