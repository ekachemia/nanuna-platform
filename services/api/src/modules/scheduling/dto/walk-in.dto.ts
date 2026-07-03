import { z } from 'zod';

/**
 * Typed contract for us_walk_in_booking — the reception-created walk-in
 * (see stories/us_walk_in_booking/tech.md §Typed Contract Slot).
 *
 * A reception_admin slots an ON-ARRIVAL walk-in for a chosen mother. Two structural
 * differences from us_book_appointment's self-service create:
 *
 *   1. mother_id is SERVER-RESOLVED from a `motherId` in the body (D-3, AC-1): the
 *      operator books FOR the mother, so the booking belongs to *her*, not the
 *      operator. It is validated as an existing role='mother' user before the insert
 *      — never trusted raw, never taken from the operator's session. The operator is
 *      the AUDIT_LOG actor (§M+2), the mother is the row owner.
 *   2. NO 1h-lead / 30-day-horizon (D-2, AC-4) — a walk-in starts now by definition.
 *      `startAt` is optional and defaults to server now(); only no-double-book
 *      (§M+3.1) + active-resource (EDGE-3) checks gate it.
 *
 * The booking is created type='walk_in', status='in_progress', visit_id=NULL (D-1,
 * AC-1). It REUSES the exact BOOKINGS table + the two EXCLUDE constraints from
 * us_book_appointment — walk-ins and appointments share ONE constraint space, so a
 * walk-in cannot double-book a provider/room held by an appointment, and vice-versa
 * (EDGE-1, §M+3.1, AC-2). The 409 shape (BookingConflictError) is reused.
 *
 * Money note (§M+1): as with appointments, there is NO money field on a walk-in — the
 * fee/charge is billing's, composed at render on the open visit (OOS-3/OOS-4).
 */

// POST /v1/scheduling/bookings/walk-in  (reception_admin / admin only) -----------
// end_at>start_at is checked here (EDGE-3, 422) only when startAt is present; when
// startAt is omitted the service anchors it to server now() then re-checks against
// endAt. There is deliberately NO horizon/lead refine — walk-ins are exempt (D-2).
export const CreateWalkInRequest = z
  .object({
    /** the arriving mother — server-validated as an existing role='mother' user (D-3, AC-1). */
    motherId: z.string().uuid(),
    serviceId: z.string().uuid(),
    providerId: z.string().uuid(),
    roomId: z.string().uuid(),
    /** optional; defaults to server now() (D-2, AC-4). NO horizon/lead applies. */
    startAt: z.string().datetime().optional(),
    endAt: z.string().datetime(),
  })
  .refine((b) => !b.startAt || new Date(b.endAt).getTime() > new Date(b.startAt).getTime(), {
    message: 'end_at must be after start_at', // EDGE-3
    path: ['endAt'],
  });
export type CreateWalkInRequest = z.infer<typeof CreateWalkInRequest>;

// The read model (Booking), the 409 shape (BookingConflictError), and the
// scheduling.booking.created event are REUSED verbatim from booking.dto.ts — a
// walk-in and an appointment share one read/response contract (D-4). Re-exported
// here so callers of the walk-in surface have a single import site.
export type {
  Booking,
  BookingConflictError,
  BookingStatus,
  BookingType,
  SchedulingBookingCreatedEvent,
} from './booking.dto.js';
