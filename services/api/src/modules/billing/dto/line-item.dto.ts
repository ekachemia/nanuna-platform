import { z } from 'zod';

/**
 * Typed contract for us_post_charges (see stories/us_post_charges/tech.md
 * §Typed Contract Slot).
 *
 * The single attach point where all four LINE_ITEMS.type values land on the one
 * open VISIT: reception-posted cafe/retail (this HTTP body) + event-driven
 * service/childcare (the consumed-event interfaces below).
 *
 * Money note (§M+1): amountGel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive
 * — SNAPSHOTTED at post time (D-3), never recomputed from the live catalog.
 */

export const LineItemType = z.enum(['service', 'childcare', 'cafe', 'retail']);
export type LineItemType = z.infer<typeof LineItemType>;

/**
 * POST /v1/billing/visits/:id/line-items body — reception posts a cafe/retail
 * charge. Carries only the catalog item + optional quantity (default 1); the
 * price is snapshotted server-side from the catalog row, never trusted from the
 * body (D-3). The visit id is the path param; the operator id is the session.
 */
export const PostChargeRequest = z.object({
  catalogItemId: z.string().uuid(),
  quantity: z.number().int().positive().default(1),
});
export type PostChargeRequest = z.infer<typeof PostChargeRequest>;

/** Canonical read model for a line item. amountGel is tetri (integer minor units). */
export interface LineItemDto {
  id: string; // uuid
  visitId: string; // uuid → visits(id)
  type: 'service' | 'childcare' | 'cafe' | 'retail';
  sourceRef: string | null; // catalog_item_id | booking_id | custody_id
  description: string;
  quantity: number;
  amountGel: number; // tetri, VAT-inclusive — SNAPSHOTTED at post (D-3)
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null; // set on void (us_void_line_item, D-2); null while live
  createdAt: string; // ISO timestamp
}

/**
 * scheduling.booking.done — consumed by billing → a `service` line item.
 * De-duped on (visitId, bookingId=source_ref) (AC-2, EDGE-2). The amount is the
 * service price computed by scheduling (D-2); billing only attaches it.
 */
export interface SchedulingBookingDoneEvent {
  type: 'scheduling.booking.done';
  visitId: string;
  bookingId: string; // → source_ref
  amountGel: number; // service price (tetri), computed by scheduling
  description?: string; // optional label (e.g. the service name)
}

/**
 * childcare.custody.released — consumed by billing → a `childcare` line item.
 * De-duped on (visitId, custodyId=source_ref) (AC-3, EDGE-2). The amount is the
 * metered charge computed once by childcare from authoritative timestamps (§8).
 */
export interface ChildcareCustodyReleasedEvent {
  type: 'childcare.custody.released';
  visitId: string;
  custodyId: string; // → source_ref
  billedGel: number; // metered charge (tetri), computed by childcare (§8)
  description?: string; // optional label (e.g. "Childcare 45 min")
}

/**
 * Result of consuming an event-driven charge. `created` is false when the event
 * was a redelivery de-duped by the partial-unique index (no second row, no second
 * audit) — the exactly-once no-op (EDGE-2, §M+3.4).
 */
export interface ConsumeChargeResult {
  lineItem: LineItemDto | null;
  created: boolean;
}

/**
 * Typed contract for us_void_line_item (see stories/us_void_line_item/tech.md
 * §Typed Contract Slot).
 *
 * POST /v1/billing/line-items/:id/void — reception voids a mistaken/cancelled
 * charge on an OPEN visit (pre-settlement, D-1). The body carries only the
 * required reason; the actor (voidedBy) is the session, never the body (§3).
 */

/**
 * Void request body. reason is required, trimmed, non-empty — a blank/whitespace
 * reason is rejected by Zod before any DB work (AC-2, EDGE-3). Bounded to 300
 * chars to match the line_items description budget.
 */
export const VoidLineItemRequest = z.object({
  reason: z.string().trim().min(1).max(300),
});
export type VoidLineItemRequest = z.infer<typeof VoidLineItemRequest>;

/**
 * Void response. `voided` is true on a real void, false on an idempotent no-op
 * (the item was already voided — original metadata preserved, no second audit or
 * event) (AC-5, EDGE-4). `lineItem` is the voided row either way.
 */
export interface VoidLineItemResponse {
  lineItem: LineItemDto;
  voided: boolean;
}

/**
 * billing.line_item.voided — emitted on a REAL void only, never on the idempotent
 * no-op (AC-5, EDGE-4). Downstream consumers (e.g. tab display refresh) react to
 * a charge being removed from the tab.
 */
export interface BillingLineItemVoidedEvent {
  type: 'billing.line_item.voided';
  visitId: string;
  lineItemId: string;
  voidedBy: string;
  reason: string;
}
