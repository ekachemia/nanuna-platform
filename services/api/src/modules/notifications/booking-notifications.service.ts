import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, lt, sql as dsql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { notifications } from '../../db/schema/notifications.js';
import {
  scheduledNotifications,
  type ScheduledNotificationRow,
} from '../../db/schema/scheduled-notifications.js';
import {
  type BookingChangedEvent,
  type BookingCreatedEvent,
  confirmationDedupeKey,
  type FireReminderResult,
  type HandleBookingCreatedResult,
  REMINDER_LEAD_MS,
  reminderDedupeKey,
  type ReminderPayload,
} from './dto/booking-notification.dto.js';
import {
  renderBookingConfirmation,
  renderBookingReminder,
  reminderInputFromPayload,
} from './emails/booking-emails.js';
import { EMAIL_SENDER, type EmailSender } from './resend.client.js';

/**
 * Re-validation port: at fire time the worker re-reads scheduling state so a
 * cancelled/no_show/moved booking never gets a stale reminder (tech.md AC-4,
 * belt-and-braces with the cancel event). Injected so tests stub it (the
 * scheduling read is a cross-service contract, not a cross-schema JOIN).
 */
export interface BookingStateReader {
  /** Returns null if the booking no longer exists (hard-deleted, RISK-2). */
  read(bookingId: string): Promise<{ status: string; startAt: string } | null>;
}
export const BOOKING_STATE_READER = Symbol('BOOKING_STATE_READER');

/** Injectable clock so reminder-firing tests are deterministic (no sleeps). */
export interface Clock {
  now(): Date;
}
export const CLOCK = Symbol('CLOCK');
export const systemClock: Clock = { now: () => new Date() };

/** Rows stuck in 'sending' longer than this are requeued by the reaper (BLOCKING FIX). */
export const REAPER_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
/** Backoff added to fire_at when a send fails and the row is requeued (EDGE-1). */
export const RETRY_BACKOFF_MS = 5 * 60 * 1000; // 5 minutes

const ACTIVE_BOOKING_STATUSES = new Set(['booked', 'in_progress']);

/**
 * booking-notifications — the FIRST notifications-owned send
 * (us_booking_confirmation_email). Consumes scheduling's booking events and:
 *   1. sends a confirmation immediately on scheduling.booking.created, and
 *   2. schedules a 2h-before reminder (if start ≥ 2h away) in
 *      public.scheduled_notifications, fired by a minute-poll worker with
 *      claim → commit → send → confirm + a reaper (tech.md D-3 / D-5, BLOCKING FIX).
 *
 * Every send records a public.notifications row (kind ∈ {booking_confirmation,
 * booking_reminder}) and an AUDIT_LOG entry in the SAME transaction (§M+2). The
 * unique dedupe_key + the Resend idempotency key make at-least-once transport
 * effectively exactly-once to the user (AC-6, EDGE-4, crash recovery). The
 * recipient is producer-authoritative from the event — never client-supplied. No
 * token/PII beyond the mother's own booking details is written (sensitivity=false).
 */
@Injectable()
export class BookingNotificationsService {
  private readonly logger = new Logger(BookingNotificationsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    @Inject(BOOKING_STATE_READER) private readonly bookings: BookingStateReader,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // -------------------------------------------------------------------------
  // AC-1 / AC-5 / AC-6 — confirmation on booking.created + reminder scheduling.
  // -------------------------------------------------------------------------
  async handleBookingCreated(event: BookingCreatedEvent): Promise<HandleBookingCreatedResult> {
    const confDedupe = confirmationDedupeKey(event.booking_id);

    // Step 1 — idempotent claim of the confirmation row (queued). ON CONFLICT DO
    // NOTHING is the dedupe guarantee; a redelivered event returns no row (AC-6).
    const inserted = await this.db
      .insert(notifications)
      .values({
        motherId: event.mother_id,
        kind: 'booking_confirmation',
        toEmail: event.to_email,
        status: 'queued',
        dedupeKey: confDedupe,
      })
      .onConflictDoNothing({ target: notifications.dedupeKey })
      .returning();

    if (inserted.length === 0) {
      // Redelivered event — confirmation already handled. The reminder row is also
      // dedupe-guarded, so it is safe to no-op here (AC-6, EDGE-4).
      return { outcome: 'duplicate' };
    }
    const confRow = inserted[0]!;

    // Step 4 (scheduled with step 1's intent) — schedule the reminder iff the start
    // is ≥ 2h away. Done BEFORE the network send so a send failure never loses the
    // schedule; ON CONFLICT DO NOTHING keeps it idempotent (EDGE-4). Walk-in /
    // same-day (< 2h away) ⇒ NO reminder row (AC-5).
    const startMs = new Date(event.start_at).getTime();
    const nowMs = this.clock.now().getTime();
    let reminderScheduled = false;
    if (startMs - nowMs >= REMINDER_LEAD_MS) {
      const payload: ReminderPayload = {
        serviceName: event.service_name,
        providerName: event.provider_name,
        roomName: event.room_name,
        startAt: event.start_at,
        endAt: event.end_at,
        type: event.type,
      };
      const schedInserted = await this.db
        .insert(scheduledNotifications)
        .values({
          kind: 'booking_reminder',
          bookingId: event.booking_id,
          motherId: event.mother_id,
          toEmail: event.to_email,
          fireAt: new Date(startMs - REMINDER_LEAD_MS),
          status: 'pending',
          dedupeKey: reminderDedupeKey(event.booking_id),
          payload,
        })
        .onConflictDoNothing({ target: scheduledNotifications.dedupeKey })
        .returning();
      reminderScheduled = schedInserted.length > 0;
    }

    // Step 2 — render + send the confirmation OUTSIDE any txn (mirrors the reminder
    // ordering; the persisted queued dedupe row + the Resend idempotency key close
    // the crash-after-send window). On failure ⇒ failed + reason for retry (AC-3).
    const rendered = renderBookingConfirmation({
      serviceName: event.service_name,
      providerName: event.provider_name,
      roomName: event.room_name,
      startAt: event.start_at,
      endAt: event.end_at,
    });
    try {
      await this.email.send({
        to: event.to_email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: confDedupe,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'confirmation send error';
      await this.markFailed(confRow.id, reason);
      return { outcome: 'processed', confirmationId: confRow.id, reminderScheduled };
    }

    // Step 3 — confirm sent + audit in ONE transaction (§M+2).
    await this.markSentWithAudit(
      confRow.id,
      'notification.booking_confirmation.sent',
      'booking_confirmation',
      event.mother_id,
      event.to_email,
    );
    return { outcome: 'processed', confirmationId: confRow.id, reminderScheduled };
  }

  // -------------------------------------------------------------------------
  // AC-2 / AC-3 / AC-4 / EDGE-1 / EDGE-2 / EDGE-3 / EDGE-4 / BLOCKING FIX —
  // the cron worker: claim → commit → send → confirm.
  // -------------------------------------------------------------------------

  /** Poll + fire all due reminders (called every minute by the Nest @Interval). */
  async fireDueReminders(batch = 50): Promise<FireReminderResult[]> {
    const now = this.clock.now();
    // postgres-js binds timestamptz params as ISO strings, not Date objects.
    const nowIso = now.toISOString();
    const results: FireReminderResult[] = [];

    // Txn 1 — claim due rows under FOR UPDATE SKIP LOCKED so concurrent workers
    // never double-claim (EDGE-4). No network call inside this txn (BLOCKING FIX).
    const claimed = await this.db.transaction(async (tx) => {
      const rows = await tx.execute(dsql`
        UPDATE public.scheduled_notifications
           SET status = 'sending', claimed_at = ${nowIso}, updated_at = ${nowIso}
         WHERE id IN (
           SELECT id FROM public.scheduled_notifications
            WHERE status = 'pending' AND fire_at <= ${nowIso}
            ORDER BY fire_at
            FOR UPDATE SKIP LOCKED
            LIMIT ${batch}
         )
        RETURNING id, kind, booking_id AS "bookingId", mother_id AS "motherId",
                  to_email AS "toEmail", fire_at AS "fireAt", status,
                  claimed_at AS "claimedAt", dedupe_key AS "dedupeKey",
                  payload, created_at AS "createdAt", updated_at AS "updatedAt"`);
      return rows as unknown as ScheduledNotificationRow[];
    });

    for (const row of claimed) {
      results.push(await this.fireOne(row));
    }
    return results;
  }

  /**
   * Fire a single already-claimed ('sending') reminder: re-validate → send outside
   * the txn → confirm. Public so the crash-recovery test can drive one row.
   */
  async fireOne(row: ScheduledNotificationRow): Promise<FireReminderResult> {
    const dedupe = row.dedupeKey;
    const payload = row.payload as ReminderPayload;

    // Re-validate against scheduling state at fire time (AC-4, EDGE-2, EDGE-3).
    const state = await this.bookings.read(row.bookingId);
    const now = this.clock.now();
    if (!state || !ACTIVE_BOOKING_STATUSES.has(state.status)) {
      // Cancelled / no_show / gone ⇒ suppress; never send a stale reminder (AC-4).
      await this.setScheduledStatus(row.id, 'suppressed');
      return { outcome: 'suppressed', scheduledId: row.id };
    }
    const startMs = new Date(state.startAt).getTime();
    if (startMs !== new Date(payload.startAt).getTime()) {
      // Time changed since scheduling ⇒ this reminder is for the wrong time.
      if (startMs - now.getTime() >= REMINDER_LEAD_MS) {
        // Still ≥ 2h out ⇒ reschedule to the new fire_at (EDGE-2).
        await this.rescheduleTo(row.id, new Date(startMs - REMINDER_LEAD_MS));
      } else {
        await this.setScheduledStatus(row.id, 'suppressed');
      }
      return { outcome: 'suppressed', scheduledId: row.id };
    }
    if (startMs <= now.getTime()) {
      // Appointment already started ⇒ no late force-send (EDGE-3).
      await this.setScheduledStatus(row.id, 'skipped');
      return { outcome: 'skipped', scheduledId: row.id };
    }

    // Persist the NOTIFICATIONS queued dedupe row BEFORE the send (crash safety).
    // ON CONFLICT DO NOTHING: a re-claim after a crash reuses the existing row.
    let notifId: string;
    const insertedNotif = await this.db
      .insert(notifications)
      .values({
        motherId: row.motherId,
        kind: 'booking_reminder',
        toEmail: row.toEmail,
        status: 'queued',
        dedupeKey: dedupe,
      })
      .onConflictDoNothing({ target: notifications.dedupeKey })
      .returning();
    if (insertedNotif.length > 0) {
      notifId = insertedNotif[0]!.id;
    } else {
      const [existing] = await this.db
        .select()
        .from(notifications)
        .where(eq(notifications.dedupeKey, dedupe));
      // Already sent on a prior attempt (crash recovery) ⇒ just confirm the row.
      if (existing!.status === 'sent') {
        await this.setScheduledStatus(row.id, 'fired');
        return { outcome: 'sent', scheduledId: row.id, notificationId: existing!.id };
      }
      notifId = existing!.id;
    }

    // Send OUTSIDE any transaction with the Resend idempotency key = dedupe_key
    // (BLOCKING FIX). A retry after an ambiguous response is de-duplicated by Resend.
    const rendered = renderBookingReminder(reminderInputFromPayload(payload));
    try {
      await this.email.send({
        to: row.toEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: dedupe,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'reminder send error';
      // Send failed ⇒ NOTIFICATIONS failed + requeue the scheduled row with backoff
      // (EDGE-1). The persisted dedupe row blocks a duplicate insert on retry.
      await this.markFailed(notifId, reason);
      await this.requeueWithBackoff(row.id);
      return { outcome: 'failed', scheduledId: row.id, failureReason: reason };
    }

    // Txn 2 — confirm: NOTIFICATIONS queued → sent + audit, scheduled row → fired.
    await this.markSentWithAudit(
      notifId,
      'notification.booking_reminder.sent',
      'booking_reminder',
      row.motherId,
      row.toEmail,
    );
    await this.setScheduledStatus(row.id, 'fired');
    return { outcome: 'sent', scheduledId: row.id, notificationId: notifId };
  }

  /** Reaper — requeue rows stuck in 'sending' past REAPER_TIMEOUT_MS (BLOCKING FIX). */
  async reapStuck(): Promise<number> {
    const cutoff = new Date(this.clock.now().getTime() - REAPER_TIMEOUT_MS);
    const requeued = await this.db
      .update(scheduledNotifications)
      .set({ status: 'pending', claimedAt: null, updatedAt: new Date() })
      .where(
        and(
          eq(scheduledNotifications.status, 'sending'),
          lt(scheduledNotifications.claimedAt, cutoff),
        ),
      )
      .returning({ id: scheduledNotifications.id });
    return requeued.length;
  }

  // -------------------------------------------------------------------------
  // AC-4 / EDGE-2 — cancel / reschedule event handling (belt-and-braces).
  // -------------------------------------------------------------------------
  async handleBookingChanged(event: BookingChangedEvent): Promise<void> {
    const dedupe = reminderDedupeKey(event.booking_id);
    if (event.new_status && !ACTIVE_BOOKING_STATUSES.has(event.new_status)) {
      // cancelled / no_show / done ⇒ suppress the pending reminder (AC-4).
      await this.db
        .update(scheduledNotifications)
        .set({ status: 'suppressed', updatedAt: new Date() })
        .where(
          and(
            eq(scheduledNotifications.dedupeKey, dedupe),
            eq(scheduledNotifications.status, 'pending'),
          ),
        );
      return;
    }
    if (event.new_start_at) {
      const newStartMs = new Date(event.new_start_at).getTime();
      const nowMs = this.clock.now().getTime();
      if (newStartMs - nowMs >= REMINDER_LEAD_MS) {
        // moved but still ≥ 2h out ⇒ update fire_at (EDGE-2).
        await this.db
          .update(scheduledNotifications)
          .set({ fireAt: new Date(newStartMs - REMINDER_LEAD_MS), updatedAt: new Date() })
          .where(
            and(
              eq(scheduledNotifications.dedupeKey, dedupe),
              eq(scheduledNotifications.status, 'pending'),
            ),
          );
      } else {
        // moved into/past the 2h window ⇒ suppress (EDGE-2).
        await this.db
          .update(scheduledNotifications)
          .set({ status: 'suppressed', updatedAt: new Date() })
          .where(
            and(
              eq(scheduledNotifications.dedupeKey, dedupe),
              eq(scheduledNotifications.status, 'pending'),
            ),
          );
      }
    }
  }

  // -------------------------------------------------------------------------
  // internals
  // -------------------------------------------------------------------------

  /** queued → sent + AUDIT_LOG in one txn (§M+2). Actor = system (null). */
  private async markSentWithAudit(
    notifId: string,
    action: string,
    kind: string,
    motherId: string,
    toEmail: string,
  ): Promise<void> {
    const sentAt = this.clock.now();
    await this.db.transaction(async (tx) => {
      await tx
        .update(notifications)
        .set({ status: 'sent', sentAt, updatedAt: new Date() })
        .where(eq(notifications.id, notifId));
      // Records recipient + entity; NEVER a token/link (§M+2) — none flows here.
      await tx.insert(auditLog).values({
        actorUserId: null,
        action,
        entity: 'notifications',
        entityId: notifId,
        before: { status: 'queued' },
        after: { status: 'sent', kind, motherId, toEmail, sentAt: sentAt.toISOString() },
      });
    });
  }

  /** queued → failed + reason (AC-3, EDGE-1). Best-effort; never dangling. */
  private async markFailed(notifId: string, reason: string): Promise<void> {
    try {
      await this.db
        .update(notifications)
        .set({ status: 'failed', failureReason: reason, updatedAt: new Date() })
        .where(eq(notifications.id, notifId));
    } catch (err) {
      this.logger.error(
        `failed to mark notification ${notifId} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async setScheduledStatus(
    id: string,
    status: 'fired' | 'suppressed' | 'skipped',
  ): Promise<void> {
    await this.db
      .update(scheduledNotifications)
      .set({ status, updatedAt: new Date() })
      .where(eq(scheduledNotifications.id, id));
  }

  private async rescheduleTo(id: string, fireAt: Date): Promise<void> {
    await this.db
      .update(scheduledNotifications)
      .set({ status: 'pending', fireAt, claimedAt: null, updatedAt: new Date() })
      .where(eq(scheduledNotifications.id, id));
  }

  /** Send failed ⇒ back to pending with a backoff bump (EDGE-1). */
  private async requeueWithBackoff(id: string): Promise<void> {
    const nextFire = new Date(this.clock.now().getTime() + RETRY_BACKOFF_MS);
    await this.db
      .update(scheduledNotifications)
      .set({ status: 'pending', fireAt: nextFire, claimedAt: null, updatedAt: new Date() })
      .where(eq(scheduledNotifications.id, id));
  }
}
