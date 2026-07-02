import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { catalogItems } from '../../db/schema/catalog-items.js';
import { lineItems, type LineItemRow } from '../../db/schema/line-items.js';
import { visits } from '../../db/schema/visits.js';
import type { Principal } from '../identity/auth/index.js';
import type {
  ChildcareCustodyReleasedEvent,
  ConsumeChargeResult,
  LineItemDto,
  SchedulingBookingDoneEvent,
} from './dto/line-item.dto.js';

/**
 * The Drizzle transaction handle passed to a `db.transaction(async (tx) => …)`
 * callback — derived from Database so the total-recompute helper can run inside
 * the caller's transaction with the correct type (no inline duplication).
 */
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * billing — post charges to the tab (us_post_charges).
 *
 * The single attach point where all four LINE_ITEMS.type values land on the one
 * open VISIT (§1, §9). Two write paths:
 *   (1) reception-posted cafe/retail — postCharge(); an operator posts an active
 *       CATALOG_ITEMS row with an optional quantity;
 *   (2) event-driven — consumeBookingDone()/consumeCustodyReleased(); billing
 *       consumes producer events into service/childcare line items.
 *
 * Two design rules carry the weight:
 *   - amount_gel is SNAPSHOTTED at posting time (D-3, RISK-1 non-retroactive
 *     pricing): captured tetri = price * quantity at post; NEVER joined from the
 *     live catalog at read. A later catalog edit can never re-price a posted tab.
 *   - event-driven charges are DE-DUPED on (visit_id, source_ref) at the DATABASE
 *     (partial-unique index line_items_event_dedupe) — INSERT ... ON CONFLICT DO
 *     NOTHING makes a redelivered event a clean no-op: no second row, no second
 *     audit (EDGE-2, §M+3.4 exactly-once). Cafe/retail posts are explicit operator
 *     actions and are NOT de-duped (two coffees = two rows).
 *
 * Every charge attaches only to a status='open' visit — the visit is locked FOR
 * UPDATE and the status asserted inside the transaction (AC-4, EDGE-3). Every
 * posted/consumed charge writes AUDIT_LOG line_item.posted in the SAME
 * transaction as the insert (§M+2); a de-dupe no-op writes none. The audit
 * actor + created_by is the authenticated operator (session), never client input,
 * for reception posts; event-driven charges are system-posted (actor null).
 */
@Injectable()
export class LineItemsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * AC-1, EDGE-3/EDGE-4. Reception posts a cafe/retail charge to the open visit.
   *
   * In ONE transaction:
   *  1. lock the visit FOR UPDATE, assert status='open' else 409 visit_not_open
   *     (AC-4, EDGE-3) — a charge that loses the race to close is rejected, not
   *     landed on a finalized tab;
   *  2. load the catalog item, assert active=true else 409 item_unavailable
   *     (EDGE-4) — a deactivated SKU cannot be posted;
   *  3. SNAPSHOT amount_gel = price_gel * quantity (tetri, D-3); type = the item
   *     kind (cafe|retail); source_ref = catalog_item_id; description = item name;
   *  4. insert the line_items row (created_by = operator session id);
   *  5. write AUDIT_LOG line_item.posted (§M+2);
   *  6. recompute the visit total from its non-voided line items.
   */
  async postCharge(
    visitId: string,
    catalogItemId: string,
    quantity: number,
    operator: Principal,
  ): Promise<LineItemDto> {
    const created = await this.db.transaction(async (tx) => {
      // Step 1 — lock the visit + open-visit assertion (AC-4, EDGE-3).
      const [visit] = await tx.select().from(visits).where(eq(visits.id, visitId)).for('update');
      if (!visit) throw new NotFoundException({ status: 'visit_not_found' });
      if (visit.status !== 'open') throw new ConflictException({ status: 'visit_not_open' });

      // Step 2 — catalog lookup + active assertion (EDGE-4).
      const [item] = await tx
        .select()
        .from(catalogItems)
        .where(eq(catalogItems.id, catalogItemId));
      if (!item) throw new NotFoundException({ status: 'item_unavailable' });
      if (!item.active) throw new ConflictException({ status: 'item_unavailable' });

      // Step 3 — SNAPSHOT the amount at post time (D-3). price_gel is tetri; the
      // per-row total is price * quantity. Read never re-derives this.
      const amountGel = item.priceGel * quantity;

      // Step 4 — insert the line item. created_by is the session operator (§3),
      // never client input.
      const [row] = await tx
        .insert(lineItems)
        .values({
          visitId,
          type: item.kind, // 'cafe' | 'retail' matches the item kind
          sourceRef: item.id,
          description: item.name,
          quantity,
          amountGel,
          createdBy: operator.userId,
        })
        .returning();

      const line = row!;

      // Step 5 — §M+2 audit (line_item.posted), in-transaction so an audit failure
      // rolls back the charge (no unaudited money write).
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'line_item.posted',
        entity: 'line_items',
        entityId: line.id,
        before: null,
        after: this.auditSnapshot(line),
      });

      // Step 6 — recompute the visit total from its non-voided line items.
      await this.recomputeTotal(tx, visitId);

      return line;
    });

    return this.toResponse(created);
  }

  /**
   * AC-2, EDGE-1/EDGE-2/EDGE-3. Consume scheduling.booking.done → a `service`
   * line item on the open visit. Amount comes from the event (computed by
   * scheduling, D-2). De-duped on (visit_id, booking_id) — a redelivery is a
   * clean no-op (created:false).
   */
  async consumeBookingDone(event: SchedulingBookingDoneEvent): Promise<ConsumeChargeResult> {
    return this.consumeEvent({
      visitId: event.visitId,
      type: 'service',
      sourceRef: event.bookingId,
      description: event.description ?? 'Service',
      amountGel: event.amountGel,
    });
  }

  /**
   * AC-3, EDGE-1/EDGE-2/EDGE-3. Consume childcare.custody.released → a `childcare`
   * line item on the open visit. Amount = billed_gel (computed once by childcare
   * from authoritative timestamps, §8/§M+3.4). De-duped on (visit_id, custody_id).
   */
  async consumeCustodyReleased(
    event: ChildcareCustodyReleasedEvent,
  ): Promise<ConsumeChargeResult> {
    return this.consumeEvent({
      visitId: event.visitId,
      type: 'childcare',
      sourceRef: event.custodyId,
      description: event.description ?? 'Childcare',
      amountGel: event.billedGel,
    });
  }

  /**
   * Shared event-driven consume core (AC-2/AC-3, EDGE-1/2/3). In ONE transaction:
   *  1. lock the visit FOR UPDATE + assert status='open' — an event arriving with
   *     no open visit ⇒ 404 no_open_visit surfaced (D-4, EDGE-1): never silently
   *     dropped, never attached to a closed/absent visit;
   *  2. INSERT ... ON CONFLICT (visit_id, source_ref) DO NOTHING — the DB
   *     partial-unique index is the exactly-once authority (EDGE-2, §M+3.4), not
   *     app logic. A returned row ⇒ genuine create ⇒ audit + total recompute; no
   *     row ⇒ redelivery ⇒ clean no-op (no second row, no second audit).
   * The amount is snapshotted from the event (producers own it, D-2/D-3).
   */
  private async consumeEvent(input: {
    visitId: string;
    type: 'service' | 'childcare';
    sourceRef: string;
    description: string;
    amountGel: number;
  }): Promise<ConsumeChargeResult> {
    const result = await this.db.transaction(async (tx) => {
      // Step 1 — open-visit boundary (AC-4, EDGE-1/EDGE-3). Surface, don't drop.
      const [visit] = await tx
        .select()
        .from(visits)
        .where(eq(visits.id, input.visitId))
        .for('update');
      if (!visit) throw new NotFoundException({ status: 'no_open_visit' });
      if (visit.status !== 'open') throw new ConflictException({ status: 'visit_not_open' });

      // Step 2 — idempotent, race-safe insert. The DB partial-unique index (not
      // app logic) is the exactly-once authority (§M+3.4). DO NOTHING makes a
      // redelivery return zero rows rather than raising (EDGE-2).
      const inserted = await tx
        .insert(lineItems)
        .values({
          visitId: input.visitId,
          type: input.type,
          sourceRef: input.sourceRef,
          description: input.description,
          quantity: 1, // event-driven charges are always a single metered/priced unit
          amountGel: input.amountGel, // snapshotted from the producer event (D-2/D-3)
          createdBy: null, // system-posted charge (no operator session)
        })
        .onConflictDoNothing({
          target: [lineItems.visitId, lineItems.sourceRef],
          where: sql`type IN ('service', 'childcare')`,
        })
        .returning();

      const created = inserted[0];

      // Step 3b — redelivery: no row ⇒ clean no-op. No audit, no recompute.
      if (!created) return { lineItem: null, created: false as const };

      // Step 3a — genuine create ⇒ §M+2 audit (system-posted, actor null).
      await tx.insert(auditLog).values({
        actorUserId: null,
        action: 'line_item.posted',
        entity: 'line_items',
        entityId: created.id,
        before: null,
        after: this.auditSnapshot(created),
      });

      // recompute the visit total from its non-voided line items.
      await this.recomputeTotal(tx, input.visitId);

      return { lineItem: created, created: true as const };
    });

    return {
      lineItem: result.lineItem ? this.toResponse(result.lineItem) : null,
      created: result.created,
    };
  }

  /**
   * List the line items on a visit (the tab). Operator read path; the mother's
   * own-tab read is served by RLS (mother_id = auth.uid(), migration 0014).
   */
  async listForVisit(visitId: string): Promise<LineItemDto[]> {
    const rows = await this.db
      .select()
      .from(lineItems)
      .where(eq(lineItems.visitId, visitId))
      .orderBy(lineItems.createdAt);
    return rows.map((r) => this.toResponse(r));
  }

  /**
   * Recompute visits.total_gel as the SUM of amount_gel over the visit's
   * NON-VOIDED line items (voided_at IS NULL). The single source of the tab total
   * — driven off the snapshotted per-row amounts, so a later catalog edit never
   * shifts it (D-3). Runs inside the caller's transaction so the total stays
   * atomic with the insert.
   */
  private async recomputeTotal(tx: Tx, visitId: string): Promise<void> {
    const [agg] = await tx
      .select({ total: sql<number>`coalesce(sum(${lineItems.amountGel}), 0)::bigint` })
      .from(lineItems)
      .where(and(eq(lineItems.visitId, visitId), isNull(lineItems.voidedAt)));

    await tx
      .update(visits)
      .set({ totalGel: Number(agg?.total ?? 0), updatedAt: new Date() })
      .where(eq(visits.id, visitId));
  }

  /** Full row snapshot for a create audit (§M+2). A line item holds no secrets. */
  private auditSnapshot(row: LineItemRow): Record<string, unknown> {
    return {
      id: row.id,
      visitId: row.visitId,
      type: row.type,
      sourceRef: row.sourceRef,
      description: row.description,
      quantity: row.quantity,
      amountGel: row.amountGel,
    };
  }

  private toResponse(row: LineItemRow): LineItemDto {
    return {
      id: row.id,
      visitId: row.visitId,
      type: row.type,
      sourceRef: row.sourceRef ?? null,
      description: row.description,
      quantity: row.quantity,
      amountGel: row.amountGel,
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
      voidedBy: row.voidedBy ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
