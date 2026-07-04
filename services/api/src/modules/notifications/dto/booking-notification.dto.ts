import { z } from 'zod';

/**
 * Typed contract for us_booking_confirmation_email (see
 * stories/us_booking_confirmation_email/tech.md §Typed Contract Slot).
 *
 * The notifications service consumes scheduling's in-process booking events and
 * owns the confirmation + 2h-before reminder sends via Resend. The recipient
 * (mother_id / to_email) and booking metadata are PRODUCER-AUTHORITATIVE from the
 * scheduling event — never client-supplied (mirrors the email_verification
 * recorder's webhook stance). No tokens/cards/credentials flow through here
 * (tech.md sensitivity=false).
 */

/** The 2-hour reminder lead (tech.md AC-2 / AC-5). */
export const REMINDER_LEAD_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Consumed in-process event published by scheduling on a successful booking
 * create. Richer than scheduling's current no-op stub payload by design (tech.md
 * DEP-1): it carries the rendered-email inputs so notifications never has to join
 * back across the bounded context. room_name may be absent (UX: omit the row).
 */
export const BookingCreatedEvent = z.object({
  booking_id: z.string().uuid(),
  mother_id: z.string().uuid(),
  to_email: z
    .string()
    .trim()
    .email()
    .transform((e) => e.toLowerCase()),
  service_name: z.string(),
  provider_name: z.string(),
  room_name: z.string().nullable(), // room may be absent (UX: omit row)
  start_at: z.string().datetime(), // appointment start (with tz)
  end_at: z.string().datetime(),
  type: z.enum(['appointment', 'walk_in']),
});
export type BookingCreatedEvent = z.infer<typeof BookingCreatedEvent>;

/**
 * Consumed on scheduling.booking.cancelled / .updated. Drives suppression of a
 * pending reminder (cancel/no_show) or a reschedule of fire_at (time change),
 * belt-and-braces with fire-time re-validation (AC-4, EDGE-2).
 */
export const BookingChangedEvent = z.object({
  booking_id: z.string().uuid(),
  new_status: z
    .enum(['booked', 'in_progress', 'done', 'cancelled', 'no_show'])
    .optional(),
  new_start_at: z.string().datetime().optional(),
});
export type BookingChangedEvent = z.infer<typeof BookingChangedEvent>;

export type ScheduledStatus =
  // 'sending' = claimed by a worker, send in flight (out of txn); reaped back to 'pending' if stuck.
  | 'pending'
  | 'sending'
  | 'fired'
  | 'suppressed'
  | 'rescheduled'
  | 'skipped';

/** Rendered-email inputs persisted on a scheduled reminder (payload jsonb). */
export interface ReminderPayload {
  serviceName: string;
  providerName: string;
  roomName: string | null;
  startAt: string;
  endAt: string;
  type: 'appointment' | 'walk_in';
}

/** SCHEDULED_NOTIFICATIONS read model (this story owns it). */
export interface ScheduledNotification {
  id: string;
  kind: 'booking_reminder'; // only reminder is scheduled in v1
  bookingId: string;
  motherId: string;
  toEmail: string;
  fireAt: string; // start_at − 2h
  status: ScheduledStatus;
  claimedAt: string | null; // set when a worker claims the row ('sending'); reaper basis
  dedupeKey: string; // 'booking_reminder:<booking_id>' (also the Resend idempotency key)
  payload: ReminderPayload;
  createdAt: string;
  updatedAt: string;
}

/**
 * dedupe_key per (kind, booking_id) (tech.md D-2). At most one confirmation and
 * one reminder per booking; also the Resend Idempotency-Key on each send so a
 * retry after an ambiguous response cannot double-send.
 */
export function confirmationDedupeKey(bookingId: string): string {
  return `booking_confirmation:${bookingId}`;
}
export function reminderDedupeKey(bookingId: string): string {
  return `booking_reminder:${bookingId}`;
}

/** Outcome of consuming a scheduling.booking.created event. */
export type HandleBookingCreatedResult =
  | {
      // confirmation recorded/sent; reminder scheduled iff start ≥ 2h away.
      outcome: 'processed';
      confirmationId: string;
      reminderScheduled: boolean;
    }
  | { outcome: 'duplicate' }; // redelivered event, confirmation already recorded (AC-6, EDGE-4)

/** Outcome of a single reminder fire attempt by the cron worker. */
export type FireReminderResult =
  | { outcome: 'sent'; scheduledId: string; notificationId: string }
  | { outcome: 'suppressed'; scheduledId: string } // booking cancelled/no_show/moved (AC-4)
  | { outcome: 'skipped'; scheduledId: string } // appointment already started (EDGE-3)
  | { outcome: 'failed'; scheduledId: string; failureReason: string }; // send failed, requeued w/ backoff (EDGE-1)
