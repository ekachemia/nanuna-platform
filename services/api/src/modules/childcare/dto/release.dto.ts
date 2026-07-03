import { z } from 'zod';

/**
 * Typed contract for us_child_release (see stories/us_child_release/tech.md
 * §Typed Contract Slot).
 *
 * POST /v1/childcare/release releases ONE child to the registered mother.
 * reception_admin/nanuna call it (the controller RolesGuard is the operator
 * boundary), but the authorization that actually RELEASES is the mother confirm
 * token — not the operator role (§M+3.5). The body carries the childId and the
 * raw confirm token (PIN or decoded QR payload); the child's mother_id is resolved
 * server-side from the in_care custody record (§3 — never client input).
 */

// POST /v1/childcare/release body — the child + the mother's confirm token.
export const ReleaseRequest = z.object({
  childId: z.string().uuid(),
  // raw PIN or decoded QR payload; NEVER logged in plaintext, compared by hash.
  confirmToken: z.string().min(4),
});
export type ReleaseRequest = z.infer<typeof ReleaseRequest>;

/**
 * Release outcome (tech.md typed contract). The refusal is deliberately NEUTRAL —
 * it never discloses the correct PIN, the mother's identity, or which check failed
 * (EDGE-1, D-5).
 */
export type ReleaseResult =
  | { status: 'released'; custodyId: string; childId: string; checkOutAt: string }
  | { status: 'already_released'; childId: string } // EDGE-2 loser / EDGE-3 idempotent
  | { status: 'refused' }; // AC-3 / EDGE-1 / EDGE-4 — neutral, non-disclosing

export interface ReleaseResponse {
  result: ReleaseResult;
}

/**
 * Event emitted per successful release (AC-4, D-3). Consumed downstream by
 * us_childcare_metering, which computes metered_minutes / billed_gel and the
 * childcare LINE_ITEMS entry EXACTLY ONCE keyed on the custody id (§M+3.4). This
 * story does NO money math (OOS-2) — it stamps check_out_at and emits the signal.
 */
export interface CustodyReleasedEvent {
  type: 'childcare.custody.released';
  custodyId: string;
  childId: string;
  motherId: string;
  visitId: string;
  checkInAt: string;
  checkOutAt: string;
  releasedBy: string;
}
