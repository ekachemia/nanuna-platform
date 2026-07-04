import { z } from 'zod';

/**
 * Typed contract for us_cancel_reschedule — the BOOKINGS lifecycle exits + reschedule
 * (see stories/us_cancel_reschedule/tech.md §Typed Contract Slot).
 *
 * Closes the §M BOOKINGS lifecycle owned by scheduling:
 *   - cancel           booked → cancelled  (mother-owner or reception_admin)
 *   - reschedule       stays booked, window/resource change (mother-owner or reception_admin)
 *   - no-show          booked → no_show    (reception_admin/admin only)
 *   - reverse-no-show  no_show → booked    (reception_admin/admin only, pre-settlement)
 *
 * Money model (§M+1, D-2/D-4): the late-cancel / no-show fee is COMPUTED as 50% of the
 * booked service price — `round(service.price_gel * 0.5)` in integer minor units (tetri),
 * GEL — never a flat/config amount and never hardcoded. NO money moves in scheduling
 * (OOS-1/OOS-2): scheduling only RECORDS `cancellation_fee_gel` on the booking and SIGNALS
 * billing via `scheduling.booking.cancelled`; billing creates the LINE_ITEM, payments
 * charges at settlement (§10, Q-2).
 *
 * Reschedule is a single atomic UPDATE of the existing row that the two §M+3.1 EXCLUDE
 * constraints re-validate; on `exclusion_violation` (23P01) the row is UNCHANGED (EDGE-1)
 * and the API returns the AC-4 409 slot_unavailable — reusing BookingConflictError from
 * booking.dto.ts verbatim (one constraint space with create).
 */

/** Free-cancellation cutoff (the 24h rule, D-1) + fee percentage (D-2). */
export const FREE_CANCEL_CUTOFF_MS = 24 * 60 * 60 * 1000; // 24 hours (inclusive — D-1, EDGE-2)
export const FEE_PERCENT_OF_SERVICE_PRICE = 0.5; // 50% of the booked service price (D-2)

/**
 * The late-cancel / no-show fee (D-2). COMPUTED — 50% of the booked service price, in
 * integer tetri; rounded half-up so a non-integer 50% (e.g. 4999 ⇒ 2499.5) becomes 2500.
 * Never a flat/config amount and never hardcoded.
 */
export function lateCancelNoShowFeeTetri(servicePriceTetri: number): number {
  return Math.round(servicePriceTetri * FEE_PERCENT_OF_SERVICE_PRICE);
}

// POST /v1/scheduling/bookings/:id/cancel   (mother-owner or reception_admin) -----------
/**
 * Cancel result. EDGE-3 idempotent: a re-cancel of an already-`cancelled` booking is a
 * no-op reported as `already_cancelled` — no second fee, no duplicate audit state-change.
 */
export interface CancelBookingResponse {
  status: 'cancelled' | 'already_cancelled';
  feeApplied: boolean; // true iff cancelled within 24h (AC-2)
  cancellationFeeGel: number | null; // computed 50% of the booked service price (tetri, D-2), or null when free
}

// PATCH /v1/scheduling/bookings/:id           (reschedule) ------------------------------
/**
 * Reschedule request. mother_id is NEVER in the body — ownership is enforced from the
 * session (§3, AC-6). end_at>start_at is checked here (422); horizon/lead (≥1h, ≤30d) is
 * checked in the service against server now() (AC-5/D-3), never the client clock.
 */
export const RescheduleRequest = z
  .object({
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
    providerId: z.string().uuid().optional(), // optional resource change (AC-4)
    roomId: z.string().uuid().optional(),
  })
  .refine((b) => new Date(b.endAt).getTime() > new Date(b.startAt).getTime(), {
    message: 'end_at must be after start_at',
    path: ['endAt'],
  });
export type RescheduleRequest = z.infer<typeof RescheduleRequest>;
// 200 → Booking (still status='booked', new window)
// 409 → BookingConflictError { code:'slot_unavailable' } (§M+3.1 — original unchanged, EDGE-1)
// 422 → horizon/lead (AC-5) | end<=start | booking not in 'booked' state (EDGE-4)

// POST /v1/scheduling/bookings/:id/no-show     (reception_admin/admin only) -------------
export interface NoShowResponse {
  status: 'no_show';
  cancellationFeeGel: number | null; // computed 50% of the booked service price (D-2)
}

// POST /v1/scheduling/bookings/:id/reverse-no-show  (reception_admin/admin, pre-settlement)
export interface ReverseNoShowResponse {
  status: 'booked';
  cancellationFeeGel: null; // fee cleared on reversal (EDGE-5)
}

/**
 * In-process event emitted after a fee-bearing lifecycle exit (DEP-5; consumed by
 * billing to create/reverse the fee LINE_ITEM — OOS-1/OOS-2). `status` distinguishes the
 * cancellation vs no-show origin; `reversal` marks the EDGE-5 correction (fee reversed).
 */
export interface SchedulingBookingCancelledEvent {
  type: 'scheduling.booking.cancelled';
  bookingId: string;
  motherId: string;
  serviceId: string;
  status: 'cancelled' | 'no_show' | 'booked';
  cancellationFeeGel: number | null; // the fee to bill (tetri), or null when reversed/free
  reversal?: boolean; // true on the EDGE-5 reverse-no-show correction
}
