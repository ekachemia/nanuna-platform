import { z } from 'zod';

/**
 * Typed contract for us_book_appointment — BOOKINGS (see
 * stories/us_book_appointment/tech.md §Typed Contract Slot).
 *
 * A mother self-books a future treatment. mother_id is NEVER in the request — it is
 * derived from the session (JWT sub, §3, AC-6). The whole story turns on the §M+3.1
 * no-double-book golden race, enforced by two DB EXCLUDE constraints (not app logic,
 * D-2). Horizon/lead (≤30d, ≥1h, D-1/AC-4) + end_at>start_at (EDGE-3) are validated
 * app-side; a DB CHECK backstops end_at>start_at.
 *
 * Money note (§M+1): there is NO money field on a booking — the fee/charge is
 * billing's. The service price (tetri) lives on public.services and is composed at
 * render by billing (OOS-3).
 */

/** Booking horizon (D-1, AC-4): min 1h lead, max 30 days ahead. */
export const MIN_LEAD_MS = 60 * 60 * 1000; // 1 hour
export const MAX_HORIZON_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type BookingType = 'appointment' | 'walk_in';
export type BookingStatus = 'booked' | 'in_progress' | 'done' | 'cancelled' | 'no_show';

// POST /v1/scheduling/bookings ------------------------------------------------
// mother_id is NEVER accepted from the body (§3, AC-6) — the DTO has no such field.
// end_at>start_at is checked here (EDGE-3, 422); horizon/lead is checked in the
// service against server now() (D-1, AC-4) so the client clock is never trusted.
export const CreateBookingRequest = z
  .object({
    serviceId: z.string().uuid(),
    providerId: z.string().uuid(),
    roomId: z.string().uuid(),
    startAt: z.string().datetime(), // ISO8601 (with timezone / Z)
    endAt: z.string().datetime(),
  })
  .refine((b) => new Date(b.endAt).getTime() > new Date(b.startAt).getTime(), {
    message: 'end_at must be after start_at', // EDGE-3
    path: ['endAt'],
  });
export type CreateBookingRequest = z.infer<typeof CreateBookingRequest>;

/** Canonical read model (201 on create, and each item in the own-list read). */
export interface Booking {
  id: string;
  motherId: string; // session-derived (AC-6)
  serviceId: string;
  providerId: string;
  roomId: string;
  visitId: string | null; // null until arrival (§6)
  type: BookingType; // 'appointment' here
  startAt: string;
  endAt: string;
  status: BookingStatus; // 'booked' on create
  cancellationFeeGel: number | null; // null here (set by us_cancel_reschedule)
  createdAt: string;
  updatedAt: string;
}

/** GET /v1/scheduling/bookings — the caller's OWN bookings (AC-6). */
export interface ListBookingsResponse {
  bookings: Booking[];
}

/**
 * 409 Conflict — the §M+3.1 race loser (an overlapping booking exists on the
 * provider or the room). conflictOn is best-effort attribution from the violated
 * constraint name (RISK-2); the UX recovery is the same either way.
 */
export interface BookingConflictError {
  code: 'slot_unavailable';
  conflictOn: 'provider' | 'room' | 'unknown';
  message: string;
}

/** In-process event emitted after a successful create (DEP-5; consumed by billing/notifications). */
export interface SchedulingBookingCreatedEvent {
  type: 'scheduling.booking.created';
  bookingId: string;
  motherId: string;
  serviceId: string;
  providerId: string;
  roomId: string;
  startAt: string;
  endAt: string;
}
