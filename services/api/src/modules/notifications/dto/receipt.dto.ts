import { z } from 'zod';

/**
 * Typed contract for us_receipt_email (see stories/us_receipt_email/tech.md
 * §Typed Contract Slot).
 *
 * The settlement-receipt handler consumes the in-process `billing.visit.settled`
 * event emitted by us_close_visit on the `closed → settled` transition (MVP: desk
 * mark-paid, payment_method='desk'; Wave 2: wallet auto-charge, payment_method=
 * 'wallet' — SAME event, SAME transition, so this handler is unchanged, D-5/RISK-2).
 *
 * The event carries `mother_id`, NOT `to_email` (BLOCKING FIX F-2): the recipient
 * is OWNER-AUTHORITATIVE — read from public.users by the visit's mother_id, never
 * from an event field. Money is INTEGER MINOR UNITS (tetri); it is formatted for
 * display as `₾ = tetri / 100`, two decimals (BLOCKING FIX F-1) — the value stays
 * billing's (never recomputed, OOS-1); only the presentation divides by 100.
 */

// Consumed in-process event = billing.visit.settled. NOTE: field names mirror the
// billing publisher's TS event shape (camelCase visitId/motherId/totalGel/
// paymentMethod/idempotencyKey — see billing/dto/close-visit.dto.ts
// BillingVisitSettledEvent). There is deliberately NO to_email on the event.
export const BillingVisitSettledEvent = z.object({
  type: z.literal('billing.visit.settled'),
  visitId: z.string().uuid(),
  motherId: z.string().uuid(), // recipient derived from THIS (owner-authoritative, F-2)
  totalGel: z.number().int().nonnegative(), // integer minor units (TETRI); 5000 == ₾50.00
  paymentMethod: z.enum(['desk', 'wallet']), // 'desk' in MVP; 'wallet' in Wave 2
  idempotencyKey: z.string(), // 'visit:<visitId>:settle' (from us_close_visit)
});
export type BillingVisitSettledEvent = z.infer<typeof BillingVisitSettledEvent>;

/** Line-item types grouped/labelled on the receipt (§M, AC-2). */
export type LineItemType = 'service' | 'childcare' | 'cafe' | 'retail';

/** Deterministic display order of the type sections on the receipt. */
export const LINE_ITEM_TYPE_ORDER: readonly LineItemType[] = [
  'service',
  'childcare',
  'cafe',
  'retail',
];

/** One non-voided line item to render. amountTetri is VAT-inclusive integer minor units. */
export interface ReceiptLineItem {
  type: LineItemType;
  description: string;
  amountTetri: number; // integer minor units; formatted ₾ = amountTetri / 100 (F-1)
}

/** The render model — the authoritative settled snapshot from billing + owner recipient. */
export interface ReceiptModel {
  visitId: string;
  motherId: string;
  toEmail: string; // read from public.users by visit.mother_id (owner-authoritative, F-2)
  lineItems: ReceiptLineItem[]; // NON-VOIDED only; grouped by type in the template (AC-3)
  totalTetri: number; // == VISITS.total_gel (tetri); value verbatim, FORMAT divides by 100 (F-1)
  currency: 'GEL';
}

/**
 * Money formatter — the ONLY place tetri becomes a ₾ string (BLOCKING FIX F-1).
 * The value is the authoritative billing figure (never recomputed, OOS-1); only
 * the presentation divides by 100.
 *   formatGel(12345) === '₾123.45'; formatGel(5000) === '₾50.00'; formatGel(0) === '₾0.00'
 */
export const formatGel = (tetri: number): string => `₾${(tetri / 100).toFixed(2)}`;

/**
 * dedupe_key = 'settlement_receipt:<visit_id>' (tech.md D-3). One receipt per visit
 * even under at-least-once delivery / concurrent processing — DB-enforced via the
 * unique index notifications_dedupe_key_uidx + ON CONFLICT DO NOTHING (AC-5, EDGE-3).
 */
export function receiptDedupeKeyFor(visitId: string): string {
  return `settlement_receipt:${visitId}`;
}

/** Outcome of processing a billing.visit.settled event (receipt handler result). */
export type SettlementReceiptOutcome =
  // a new receipt row created + marked sent (AC-1/AC-4)
  | { outcome: 'sent'; notificationId: string }
  // send rejected/errored ⇒ row marked failed; visit stays settled (AC-4/EDGE-2/EDGE-5)
  | { outcome: 'failed'; notificationId: string; failureReason: string }
  // duplicate billing.visit.settled ⇒ no-op on the existing row (AC-5/EDGE-3)
  | { outcome: 'duplicate'; notificationId: string }
  // the read-back visit is not 'settled' (defensive; the event should only fire on settle, EDGE-1)
  | { outcome: 'skipped'; reason: string };
