import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { LineItemsService } from '../../src/modules/billing/line-items.service.js';
import { PostChargeRequest } from '../../src/modules/billing/dto/line-item.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_post_charges [layer=be] — post charges to the tab, against the LIVE dev DB.
//
// The single attach point where all four LINE_ITEMS.type values land on the one
// open VISIT (§1, §9). We seed REAL auth.users rows (so mother_id/opened_by/
// created_by FKs hold), open a visit via SQL, and drive LineItemsService. Rules
// under test:
//   - AC-1: reception posts an active cafe/retail item ⇒ line_items row (type,
//     source_ref=catalog_item_id, snapshotted amount_gel, audit line_item.posted),
//     total recomputed; qty>1 ⇒ one row, amount = price*qty (D-5);
//   - AC-1/D-3 (RISK-1): NON-RETROACTIVE price — editing the catalog price AFTER a
//     post leaves the posted row's amount_gel unchanged; a later post uses the new
//     price;
//   - AC-2: scheduling.booking.done ⇒ one `service` line item, amount from event;
//   - AC-3: childcare.custody.released ⇒ one `childcare` line item, amount=billed;
//   - EDGE-2: duplicate event delivery ⇒ exactly one row, no 2nd audit; two coffees
//     ⇒ two rows (cafe/retail NOT de-duped);
//   - EDGE-3: post/event to a non-open (settled/payment_pending) visit ⇒ rejected;
//   - EDGE-1: event with no open visit ⇒ surfaced (no_open_visit), not dropped;
//   - EDGE-4: deactivated catalog item ⇒ item_unavailable, no row;
//   - total recompute: visits.total_gel = sum of non-voided amount_gel.
// The mandatory concurrency de-dupe race is in line-items-dedupe-race.test.ts.
// Every seeded row is cleaned up in afterAll.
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
  const email = `li_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function openVisit(status: 'open' | 'settled' | 'payment_pending' = 'open'): Promise<string> {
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
  active = true,
): Promise<string> {
  const rows = await sql`
    insert into public.catalog_items (kind, name, price_gel, active)
    values (${kind}, ${name}, ${priceGel}, ${active})
    returning id`;
  const id = rows[0]!.id as string;
  createdCatalogIds.add(id);
  return id;
}

async function lineItemRows(visitId: string) {
  return sql`select * from public.line_items where visit_id = ${visitId} order by created_at`;
}

async function auditRows(lineItemId: string) {
  return sql`
    select actor_user_id, action, before, after from public.audit_log
    where entity = 'line_items' and entity_id = ${lineItemId} and action = 'line_item.posted'`;
}

async function visitTotal(visitId: string): Promise<number> {
  const rows = await sql`select total_gel from public.visits where id = ${visitId}`;
  return Number(rows[0]!.total_gel);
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

// --- AC-1: reception posts a cafe/retail charge ----------------------------
describe('ac1_reception posts a cafe/retail charge to the open visit (AC-1)', () => {
  it('ac1_posts an active cafe item qty 1 ⇒ row (type=cafe, source_ref, snapshot amount), audit, total recomputed', async () => {
    const visit = await openVisit();
    const item = await seedCatalogItem('cafe', 'Latte', 800);

    const dto = await svc.postCharge(visit, item, 1, operatorPrincipal(operator));

    expect(dto.type).toBe('cafe');
    expect(dto.sourceRef).toBe(item);
    expect(dto.description).toBe('Latte');
    expect(dto.quantity).toBe(1);
    // snapshot amount = price_gel * qty (tetri).
    expect(dto.amountGel).toBe(800);
    expect(dto.voidedAt).toBeNull();

    const rows = await lineItemRows(visit);
    expect(rows.length).toBe(1);
    expect(rows[0]!.type).toBe('cafe');
    expect(rows[0]!.created_by).toBe(operator);
    expect(Number.isInteger(Number(rows[0]!.amount_gel))).toBe(true);

    // §M+2 audit — line_item.posted, actor = operator, before null.
    const audit = await auditRows(dto.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect(audit[0]!.before).toBeNull();
    expect((audit[0]!.after as Record<string, unknown>).amountGel).toBe(800);

    // total recomputed from non-voided line items.
    expect(await visitTotal(visit)).toBe(800);
  });

  it('ac1_posts a retail item qty 3 ⇒ one row, quantity=3, amount = price*3 (D-5)', async () => {
    const visit = await openVisit();
    const item = await seedCatalogItem('retail', 'Diaper pack', 1500);

    const dto = await svc.postCharge(visit, item, 3, operatorPrincipal(operator));

    expect(dto.type).toBe('retail');
    expect(dto.quantity).toBe(3);
    expect(dto.amountGel).toBe(4500); // 1500 * 3

    const rows = await lineItemRows(visit);
    expect(rows.length).toBe(1); // ONE row, not three (D-5)
    expect(await visitTotal(visit)).toBe(4500);
  });

  it('ac1_two different posts accumulate into the visit total', async () => {
    const visit = await openVisit();
    const coffee = await seedCatalogItem('cafe', 'Espresso', 600);
    const snack = await seedCatalogItem('retail', 'Cookie', 300);

    await svc.postCharge(visit, coffee, 2, operatorPrincipal(operator)); // 1200
    await svc.postCharge(visit, snack, 1, operatorPrincipal(operator)); // 300

    expect(await visitTotal(visit)).toBe(1500);
    expect((await lineItemRows(visit)).length).toBe(2);
  });
});

// --- AC-1 / D-3 / RISK-1: non-retroactive price snapshot -------------------
describe('ac1_non-retroactive price snapshot (D-3, RISK-1)', () => {
  it('ac1_editing the catalog price AFTER a post leaves the posted amount_gel unchanged', async () => {
    const visit = await openVisit();
    const item = await seedCatalogItem('cafe', 'Cappuccino', 900);

    const dto = await svc.postCharge(visit, item, 1, operatorPrincipal(operator));
    expect(dto.amountGel).toBe(900);

    // change the catalog price AFTER the post (a sibling story edit).
    await sql`update public.catalog_items set price_gel = 5000 where id = ${item}`;

    // the previously-posted row keeps its snapshotted amount — never re-priced.
    const rows = await lineItemRows(visit);
    expect(Number(rows[0]!.amount_gel)).toBe(900);
    // and the visit total is unchanged (driven off the snapshot, not live price).
    expect(await visitTotal(visit)).toBe(900);
  });

  it('ac1_a NEW post after a price edit uses the NEW price; the old row is untouched', async () => {
    const visit = await openVisit();
    const item = await seedCatalogItem('cafe', 'Mocha', 700);

    const first = await svc.postCharge(visit, item, 1, operatorPrincipal(operator));
    expect(first.amountGel).toBe(700);

    await sql`update public.catalog_items set price_gel = 1000 where id = ${item}`;
    const second = await svc.postCharge(visit, item, 1, operatorPrincipal(operator));

    expect(second.amountGel).toBe(1000); // new post = new price
    // old row still 700; total = 700 + 1000.
    const rows = await lineItemRows(visit);
    expect(rows.map((r) => Number(r.amount_gel)).sort((a, b) => a - b)).toEqual([700, 1000]);
    expect(await visitTotal(visit)).toBe(1700);
  });
});

// --- AC-2: service line item from scheduling.booking.done ------------------
describe('ac2_a service line item arrives from scheduling.booking.done (AC-2)', () => {
  it('ac2_booking.done ⇒ one service row (source_ref=booking_id, amount from event), audited', async () => {
    const visit = await openVisit();
    const bookingId = crypto.randomUUID();

    const res = await svc.consumeBookingDone({
      type: 'scheduling.booking.done',
      visitId: visit,
      bookingId,
      amountGel: 3200,
      description: 'Prenatal massage',
    });

    expect(res.created).toBe(true);
    expect(res.lineItem!.type).toBe('service');
    expect(res.lineItem!.sourceRef).toBe(bookingId);
    expect(res.lineItem!.amountGel).toBe(3200);

    const rows = await lineItemRows(visit);
    expect(rows.length).toBe(1);
    expect(rows[0]!.created_by).toBeNull(); // system-posted

    // system-posted audit (actor null).
    const audit = await auditRows(res.lineItem!.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBeNull();

    expect(await visitTotal(visit)).toBe(3200);
  });
});

// --- AC-3: childcare line item from childcare.custody.released -------------
describe('ac3_a childcare line item arrives from childcare.custody.released (AC-3)', () => {
  it('ac3_custody.released ⇒ one childcare row (source_ref=custody_id, amount=billed_gel), audited', async () => {
    const visit = await openVisit();
    const custodyId = crypto.randomUUID();

    const res = await svc.consumeCustodyReleased({
      type: 'childcare.custody.released',
      visitId: visit,
      custodyId,
      billedGel: 1800,
      description: 'Childcare 45 min',
    });

    expect(res.created).toBe(true);
    expect(res.lineItem!.type).toBe('childcare');
    expect(res.lineItem!.sourceRef).toBe(custodyId);
    expect(res.lineItem!.amountGel).toBe(1800);
    expect(await visitTotal(visit)).toBe(1800);
  });
});

// --- EDGE-2: duplicate event delivery + cafe/retail repeats -----------------
describe('edge2_de-dupe on event-driven charges; cafe/retail repeats allowed (EDGE-2, §M+3.4)', () => {
  it('edge2_duplicate booking.done ⇒ exactly one line item, no second audit (no-op)', async () => {
    const visit = await openVisit();
    const bookingId = crypto.randomUUID();
    const event = {
      type: 'scheduling.booking.done' as const,
      visitId: visit,
      bookingId,
      amountGel: 2500,
    };

    const first = await svc.consumeBookingDone(event);
    expect(first.created).toBe(true);

    const second = await svc.consumeBookingDone(event); // redelivery
    expect(second.created).toBe(false); // clean no-op
    expect(second.lineItem).toBeNull();

    // exactly ONE row, ONE audit.
    const rows = await lineItemRows(visit);
    expect(rows.length).toBe(1);
    const audit = await auditRows(first.lineItem!.id);
    expect(audit.length).toBe(1);
    // total counted once.
    expect(await visitTotal(visit)).toBe(2500);
  });

  it('edge2_duplicate custody.released ⇒ exactly one childcare line item', async () => {
    const visit = await openVisit();
    const custodyId = crypto.randomUUID();
    const event = {
      type: 'childcare.custody.released' as const,
      visitId: visit,
      custodyId,
      billedGel: 900,
    };

    await svc.consumeCustodyReleased(event);
    const dup = await svc.consumeCustodyReleased(event);
    expect(dup.created).toBe(false);
    expect((await lineItemRows(visit)).length).toBe(1);
  });

  it('edge2_reception posts the SAME cafe item twice ⇒ TWO rows (not de-duped)', async () => {
    const visit = await openVisit();
    const item = await seedCatalogItem('cafe', 'Flat white', 850);

    await svc.postCharge(visit, item, 1, operatorPrincipal(operator));
    await svc.postCharge(visit, item, 1, operatorPrincipal(operator)); // two coffees

    const rows = await lineItemRows(visit);
    expect(rows.length).toBe(2); // both allowed
    expect(await visitTotal(visit)).toBe(1700);
  });

  it('edge2_same source_ref on DIFFERENT visits is allowed (dedupe is per-visit)', async () => {
    const visitA = await openVisit();
    const visitB = await openVisit();
    const bookingId = crypto.randomUUID();

    const a = await svc.consumeBookingDone({
      type: 'scheduling.booking.done',
      visitId: visitA,
      bookingId,
      amountGel: 500,
    });
    const b = await svc.consumeBookingDone({
      type: 'scheduling.booking.done',
      visitId: visitB,
      bookingId,
      amountGel: 500,
    });
    expect(a.created).toBe(true);
    expect(b.created).toBe(true);
  });
});

// --- EDGE-3: post/event to a non-open visit --------------------------------
describe('edge3_charges attach only to an open visit (AC-4, EDGE-3)', () => {
  it('edge3_reception post to a settled visit ⇒ visit_not_open, no row', async () => {
    const visit = await openVisit('settled');
    const item = await seedCatalogItem('cafe', 'Tea', 400);

    await expect(
      svc.postCharge(visit, item, 1, operatorPrincipal(operator)),
    ).rejects.toMatchObject({ response: { status: 'visit_not_open' } });

    expect((await lineItemRows(visit)).length).toBe(0);
  });

  it('edge3_reception post to a payment_pending visit ⇒ visit_not_open', async () => {
    const visit = await openVisit('payment_pending');
    const item = await seedCatalogItem('retail', 'Wipes', 350);
    await expect(
      svc.postCharge(visit, item, 1, operatorPrincipal(operator)),
    ).rejects.toMatchObject({ response: { status: 'visit_not_open' } });
  });

  it('edge3_booking.done to a settled visit ⇒ visit_not_open, not attached', async () => {
    const visit = await openVisit('settled');
    await expect(
      svc.consumeBookingDone({
        type: 'scheduling.booking.done',
        visitId: visit,
        bookingId: crypto.randomUUID(),
        amountGel: 1000,
      }),
    ).rejects.toMatchObject({ response: { status: 'visit_not_open' } });
    expect((await lineItemRows(visit)).length).toBe(0);
  });
});

// --- EDGE-1: event with no open visit --------------------------------------
describe('edge1_event with no open visit is surfaced, not dropped (EDGE-1, D-4)', () => {
  it('edge1_booking.done for an absent visit ⇒ no_open_visit (surfaced error)', async () => {
    const ghost = crypto.randomUUID();
    await expect(
      svc.consumeBookingDone({
        type: 'scheduling.booking.done',
        visitId: ghost,
        bookingId: crypto.randomUUID(),
        amountGel: 1000,
      }),
    ).rejects.toMatchObject({ response: { status: 'no_open_visit' } });
  });

  it('edge1_custody.released for an absent visit ⇒ no_open_visit', async () => {
    await expect(
      svc.consumeCustodyReleased({
        type: 'childcare.custody.released',
        visitId: crypto.randomUUID(),
        custodyId: crypto.randomUUID(),
        billedGel: 500,
      }),
    ).rejects.toMatchObject({ response: { status: 'no_open_visit' } });
  });
});

// --- EDGE-4: deactivated / unknown catalog item ----------------------------
describe('edge4_posting a deactivated or unknown catalog item (EDGE-4, AC-4)', () => {
  it('edge4_deactivated (active=false) item ⇒ item_unavailable, no row', async () => {
    const visit = await openVisit();
    const item = await seedCatalogItem('cafe', 'Discontinued', 500, false);

    await expect(
      svc.postCharge(visit, item, 1, operatorPrincipal(operator)),
    ).rejects.toMatchObject({ response: { status: 'item_unavailable' } });
    expect((await lineItemRows(visit)).length).toBe(0);
  });

  it('edge4_unknown catalog item id ⇒ item_unavailable, no row', async () => {
    const visit = await openVisit();
    await expect(
      svc.postCharge(visit, crypto.randomUUID(), 1, operatorPrincipal(operator)),
    ).rejects.toMatchObject({ response: { status: 'item_unavailable' } });
    expect((await lineItemRows(visit)).length).toBe(0);
  });
});

// --- Typed contract (PostChargeRequest) ------------------------------------
describe('dto_post-charge request contract (typed contract slot)', () => {
  it('rejects a missing catalogItemId', () => {
    expect(PostChargeRequest.safeParse({}).success).toBe(false);
  });
  it('rejects a non-uuid catalogItemId', () => {
    expect(PostChargeRequest.safeParse({ catalogItemId: 'nope' }).success).toBe(false);
  });
  it('defaults quantity to 1 when omitted', () => {
    const parsed = PostChargeRequest.parse({ catalogItemId: crypto.randomUUID() });
    expect(parsed.quantity).toBe(1);
  });
  it('rejects a zero / negative / non-integer quantity', () => {
    const id = crypto.randomUUID();
    expect(PostChargeRequest.safeParse({ catalogItemId: id, quantity: 0 }).success).toBe(false);
    expect(PostChargeRequest.safeParse({ catalogItemId: id, quantity: -1 }).success).toBe(false);
    expect(PostChargeRequest.safeParse({ catalogItemId: id, quantity: 1.5 }).success).toBe(false);
  });
});
