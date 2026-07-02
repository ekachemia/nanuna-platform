import { customType, index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { notificationKind } from './notifications.js';

/**
 * public.scheduled_notifications — the durable reminder queue owned by the
 * notifications service (us_booking_confirmation_email). Created by migration
 * 0018.
 *
 * MUST match supabase/migrations/0018_scheduled_notifications.sql.
 *
 * On scheduling.booking.created (start_at ≥ 2h away) a row is inserted at
 * fire_at = start_at − 2h. A minute-poll Nest worker claims due rows with
 * FOR UPDATE SKIP LOCKED (status → 'sending', claimed_at set), sends the reminder
 * OUTSIDE the claiming transaction with a Resend idempotency key = dedupe_key,
 * then confirms (status → 'fired'); a reaper requeues rows stuck in 'sending'
 * past a timeout (tech.md D-3 / D-5, BLOCKING FIX).
 *
 * Idempotency (tech.md D-2): dedupe_key is UNIQUE — 'booking_reminder:<booking_id>'
 * — so at most one pending reminder per booking (EDGE-4). booking_id references a
 * SCHEDULING-owned id with NO cross-service FK (separate bounded context,
 * RISK-2); staleness is handled by fire-time re-validation (AC-4). Service-role
 * only (RLS enabled, no client policies — migration 0018).
 */
export const scheduledStatus = pgEnum('scheduled_status', [
  'pending',
  'sending',
  'fired',
  'suppressed',
  'rescheduled',
  'skipped',
]);

/** citext is a Postgres extension type (case-insensitive text); model it as text in Drizzle. */
const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const scheduledNotifications = pgTable(
  'scheduled_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** reuses public.notification_kind; only 'booking_reminder' is scheduled in v1. */
    kind: notificationKind('kind').notNull(),
    /** scheduling-owned booking id — NO cross-service FK (RISK-2); re-validated at fire time. */
    bookingId: uuid('booking_id').notNull(),
    /** recipient mother id (denorm snapshot for the send). */
    motherId: uuid('mother_id').notNull(),
    /** recipient address snapshot (normalized). */
    toEmail: citext('to_email').notNull(),
    /** start_at − 2h; a reschedule updates this or suppresses (EDGE-2). */
    fireAt: timestamp('fire_at', { withTimezone: true }).notNull(),
    /** pending → sending → (fired | back to pending w/ backoff); suppressed/rescheduled/skipped. */
    status: scheduledStatus('status').notNull().default('pending'),
    /** set when a worker claims the row ('sending'); the reaper's stuck-row basis (BLOCKING FIX). */
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    /** UNIQUE idempotency key; 'booking_reminder:<booking_id>' — also the Resend idempotency key (D-2). */
    dedupeKey: text('dedupe_key').notNull(),
    /** rendered-email inputs (service/provider/room/start/end/type/locale). */
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // one reminder schedule per booking (EDGE-4).
    dedupeKeyUidx: uniqueIndex('scheduled_notifications_dedupe_key_uidx').on(table.dedupeKey),
    // the worker's due-row poll: status='pending' AND fire_at <= now().
    statusFireAtIdx: index('scheduled_notifications_status_fire_at_idx').on(table.status, table.fireAt),
    // the reaper's stuck-row sweep: status='sending' AND claimed_at < now() − reaper_timeout.
    statusClaimedAtIdx: index('scheduled_notifications_status_claimed_at_idx').on(table.status, table.claimedAt),
  }),
);

export type ScheduledNotificationRow = typeof scheduledNotifications.$inferSelect;
export type NewScheduledNotificationRow = typeof scheduledNotifications.$inferInsert;
