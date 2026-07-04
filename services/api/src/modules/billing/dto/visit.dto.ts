import { z } from 'zod';

/**
 * Typed contract for us_open_visit (see stories/us_open_visit/tech.md
 * §Typed Contract Slot).
 *
 * POST /v1/billing/visits opens (or reuses) the mother's single OPEN visit.
 * Only reception_admin/admin may call it (§3); the operator id (openedBy) comes
 * from the session, NEVER the body. The body carries only the target motherId.
 *
 * Money note (§M+1): total_gel is INTEGER MINOR UNITS (tetri), GEL,
 * VAT-inclusive — 0 at open, finalized at close (D-4). No amount is computed
 * here.
 */

// POST /v1/billing/visits body — only the mother the visit is for.
export const OpenVisitRequest = z.object({
  motherId: z.string().uuid(),
});
export type OpenVisitRequest = z.infer<typeof OpenVisitRequest>;

/** Canonical read model for a visit. totalGel is tetri (integer minor units). */
export interface VisitDto {
  id: string; // uuid
  motherId: string; // uuid → USERS(role=mother)
  status: 'open' | 'payment_pending' | 'settled' | 'closed';
  openedAt: string; // ISO timestamp
  openedBy: string; // uuid → operator USERS
  closedAt: string | null;
  closedBy: string | null;
  totalGel: number; // integer minor units (tetri); 0 at open (D-4)
  // Settlement fields (us_close_visit); null until the closed → settled mark-paid.
  paymentMethod: 'desk' | 'wallet' | null;
  settledAt: string | null;
  settledBy: string | null;
}

/**
 * 201 when a NEW visit was created (audit + event fired); 200 when an existing
 * open visit was reused (AC-2/AC-3). `created` distinguishes the two.
 */
export interface OpenVisitResponse {
  visit: VisitDto;
  created: boolean; // true = newly opened; false = reused existing open visit
}

/**
 * Event published on a *new* open ONLY (never on reuse) (AC-2/D-3). Consumed
 * downstream (payments/notifications later); a no-op stub is fine for MVP (DEP-2).
 */
export interface BillingVisitOpenedEvent {
  type: 'billing.visit.opened';
  visitId: string;
  motherId: string;
  openedBy: string;
}
