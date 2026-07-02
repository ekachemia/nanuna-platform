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
