import { z } from 'zod';

/**
 * Typed contract for us_child_checkin_assign (see stories/us_child_checkin_assign/
 * tech.md §Typed Contract Slot).
 *
 * POST /v1/childcare/checkin checks one or more of a mother's present children in.
 * The body carries ONLY the childIds; mother_id, the open visit_id, and nanuna_id
 * are ALL resolved server-side (§3) — never client input. A reception_admin or
 * nanuna may call it (the controller RolesGuard is the authorization boundary).
 *
 * Each child resolves INDEPENDENTLY (AC-5): a partial block of one child does not
 * roll back the others, so the response is a per-child result array.
 */

// POST /v1/childcare/checkin body — only the children to check in.
export const CheckinRequest = z.object({
  childIds: z.array(z.string().uuid()).min(1), // resolves mother_id + open visit server-side
});
export type CheckinRequest = z.infer<typeof CheckinRequest>;

/** Per-child outcome; AC-5 — children resolve independently. */
export type CheckinChildResult =
  | {
      childId: string;
      status: 'checked_in';
      custodyId: string;
      nanunaId: string;
      checkInAt: string;
    }
  | { childId: string; status: 'already_in_care' } // AC-4 / EDGE-2
  | { childId: string; status: 'ratio_cap_reached' } // AC-3 / EDGE-1 loser / EDGE-4
  | { childId: string; status: 'child_archived' } // archived child rejected
  | { childId: string; status: 'not_found' }; // no such child under this mother

export interface CheckinResponse {
  visitId: string;
  results: CheckinChildResult[];
}

/** Custody record read model. billedGel is GEL (§M+1), set at release. */
export interface CustodyRecord {
  id: string;
  childId: string;
  motherId: string; // denorm for §3 scoping
  visitId: string;
  nanunaId: string;
  checkInAt: string;
  checkOutAt: string | null;
  status: 'in_care' | 'released';
  meteredMinutes: number | null; // set at release (us_childcare_metering)
  billedGel: number | null;
}

/**
 * Event published per successful check-in (AC-2 — the assignment). Consumed today
 * only for observability; NO billing line item at check-in — metering is at
 * release (OOS-2).
 */
export interface CustodyCheckedInEvent {
  type: 'childcare.custody.checked_in';
  custodyId: string;
  childId: string;
  motherId: string;
  visitId: string;
  nanunaId: string;
  checkedInBy: string;
}
