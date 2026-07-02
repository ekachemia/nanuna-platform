import { customType, index, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.js';

/**
 * public.notifications — the §M NOTIFICATIONS sent-email ledger, owned by the
 * notifications service. Created by us_email_verification (migration 0010).
 *
 * For kind = email_verification this table is a RECORDER of a Supabase-owned send
 * (the auth verification email is sent by Supabase Auth via Resend SMTP —
 * us_mother_signup D-3), driven by the Supabase Auth Send-Email webhook. This
 * module never calls Resend for email_verification and never holds the token
 * (tech.md D-1). The token/link is NEVER stored here (§M+2).
 *
 * Idempotency (tech.md D-2): dedupe_key is UNIQUE and keyed off values the webhook
 * carries — `email_verification:<user_id>:<sent_at>`. A redelivered webhook repeats
 * sent_at ⇒ de-dupes; a genuine resend carries a new sent_at ⇒ a new historical
 * row (AC-5). Service-role only (RLS enabled, no client policies — migration 0010).
 */
export const notificationKind = pgEnum('notification_kind', [
  'email_verification',
  'booking_confirmation',
  'booking_reminder',
  'settlement_receipt',
]);

export const notificationStatus = pgEnum('notification_status', ['queued', 'sent', 'failed']);

/** citext is a Postgres extension type (case-insensitive text); model it as text in Drizzle. */
const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** recipient mother — FK → public.users.id (ON DELETE RESTRICT in the migration). */
    motherId: uuid('mother_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: notificationKind('kind').notNull(),
    /** normalized recipient address (trim + lowercase; matches the identity spine). */
    toEmail: citext('to_email').notNull(),
    /** forward-only queued → sent | failed. */
    status: notificationStatus('status').notNull().default('queued'),
    /** UNIQUE idempotency key; 'email_verification:<user_id>:<sent_at>' (D-2). */
    dedupeKey: text('dedupe_key').notNull(),
    /** set when status → sent (from the webhook's per-send timestamp). */
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** bounce/error reason where available; the only in-scope failure is a DB/recorder write error (AC-3). */
    failureReason: text('failure_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // the idempotency guarantee — at-most-one send per subject (AC-4, EDGE-3).
    dedupeKeyUidx: uniqueIndex('notifications_dedupe_key_uidx').on(table.dedupeKey),
    // support lookup "did mother X get her verification email?".
    motherKindIdx: index('notifications_mother_kind_idx').on(table.motherId, table.kind),
    // operator sweep of `failed` rows for retry visibility (AC-3).
    statusCreatedIdx: index('notifications_status_created_idx').on(table.status, table.createdAt),
  }),
);

export type NotificationRow = typeof notifications.$inferSelect;
export type NewNotificationRow = typeof notifications.$inferInsert;
