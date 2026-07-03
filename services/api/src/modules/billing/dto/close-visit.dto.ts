import type { VisitDto } from './visit.dto.js';

/**
 * Typed contract for us_close_visit (see stories/us_close_visit/tech.md
 * §Typed Contract Slot). Two endpoints, different authz:
 *
 *  - POST /v1/billing/visits/:id/close     — finalize the tab (open → closed).
 *      Operator-only (reception_admin/admin). No body beyond the path id.
 *  - POST /v1/billing/visits/:id/mark-paid — record desk payment (closed → settled).
 *      The mother for HER OWN visit (visit.mother_id = auth.uid()) OR
 *      reception_admin/admin for any visit. No body beyond the path id.
 *
 * Money (§M+1): total_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive.
 * closed_by / settled_by come from the session, never the body (§3).
 */

// POST /v1/billing/visits/:id/close — finalize the tab (open → closed).
export interface CloseVisitResponse {
  visit: VisitDto; // status now 'closed'; total finalized
  totalGel: number; // integer minor units (tetri); sum of non-voided line items
  closed: boolean; // true on a real close; false on an idempotent no-op
}

/** 409 when close is blocked by the §10 safety gate (AC-3). */
export interface ChildrenInCareError {
  error: 'children_in_care';
  children: Array<{ childId: string; name: string; nanunaId: string | null }>;
}

// POST /v1/billing/visits/:id/mark-paid — record desk payment (closed → settled).
export interface MarkVisitPaidResponse {
  visit: VisitDto; // status now 'settled'; payment_method='desk', settled_by/settled_at set
  totalGel: number; // integer minor units (tetri); the paid total
  settled: boolean; // true on a real settle; false on an idempotent no-op (already settled)
}

/** 409 when mark-paid is attempted on a visit that is not yet 'closed' (still 'open'). */
export interface VisitNotClosedError {
  error: 'visit_not_closed';
  currentStatus: 'open';
}

/**
 * Event published on a REAL close (consumed by payments in Wave 2). Emitted once,
 * after commit, never on a no-op. idempotencyKey = `visit:<visitId>:close`.
 */
export interface BillingVisitClosedEvent {
  type: 'billing.visit.closed';
  visitId: string;
  motherId: string;
  totalGel: number; // tetri, VAT-inclusive
  idempotencyKey: string; // `visit:<visitId>:close`
}

/**
 * Event published on a REAL settle (MVP: desk mark-paid; Wave 2: wallet auto-charge
 * — SAME event, SAME transition). This is the event the settlement receipt
 * (us_receipt_email) fires on. idempotencyKey = `visit:<visitId>:settle` — the
 * exactly-once key (§M+3.4). Emitted once, after commit, never on a no-op.
 */
export interface BillingVisitSettledEvent {
  type: 'billing.visit.settled';
  visitId: string;
  motherId: string;
  totalGel: number; // tetri, VAT-inclusive
  paymentMethod: 'desk' | 'wallet'; // 'desk' in MVP; 'wallet' in Wave 2
  idempotencyKey: string; // `visit:<visitId>:settle`
}
