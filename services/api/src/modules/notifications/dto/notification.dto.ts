import { z } from 'zod';

/**
 * Typed contract for us_email_verification (see
 * stories/us_email_verification/tech.md §Typed Contract Slot).
 *
 * The recorder is driven by the SUPABASE AUTH SEND-EMAIL WEBHOOK (the real
 * producer — BLOCKING FIX, was a non-existent `identity.user.signed_up` event).
 * The signature is verified before this payload is trusted (see
 * webhook-signature.ts); Zod then validates shape. The recipient (user_id/email)
 * is producer-authoritative from the signed webhook — never client-supplied.
 */

// POST /v1/notifications/auth-webhook — Supabase-signed; signature verified before any write.
export const AuthEmailWebhookPayload = z.object({
  user_id: z.string().uuid(),
  // trim() runs before email() so a padded address validates; lowercase last —
  // normalized recipient matching the identity spine.
  email: z
    .string()
    .trim()
    .email()
    .transform((e) => e.toLowerCase()),
  email_action_type: z.enum(['signup', 'recovery', 'email_change', 'invite']),
  sent_at: z.string().datetime(), // the webhook's per-send timestamp; part of the dedupe key
});
export type AuthEmailWebhookPayload = z.infer<typeof AuthEmailWebhookPayload>;

/**
 * dedupe_key keyed off values the webhook actually carries (tech.md D-2):
 *   email_verification:<user_id>:<sent_at>
 * A redelivered webhook for the same send repeats sent_at ⇒ de-dupes (AC-4/EDGE-3);
 * a genuine resend carries a new sent_at ⇒ a new historical row (AC-5). NOT a
 * fabricated resend_seq — no producer emits one.
 */
export function dedupeKeyFor(userId: string, sentAt: string): string {
  return `email_verification:${userId}:${sentAt}`;
}

// notifications service owns this enum.
export const NotificationKind = z.enum([
  'email_verification',
  'booking_confirmation',
  'booking_reminder',
  'settlement_receipt',
]);
export type NotificationKind = z.infer<typeof NotificationKind>;

export const NotificationStatus = z.enum(['queued', 'sent', 'failed']);
export type NotificationStatus = z.infer<typeof NotificationStatus>;

/** Canonical send record (read model). */
export interface NotificationRecord {
  id: string;
  motherId: string; // = users.id (recipient mother)
  kind: NotificationKind;
  toEmail: string; // normalized recipient
  status: NotificationStatus;
  dedupeKey: string; // unique; 'email_verification:<user_id>:<sent_at>'
  sentAt: string | null;
  failureReason: string | null;
  createdAt: string;
}

/** GET /v1/notifications/:id (internal only — support/operator visibility). */
export type GetNotificationResponse = NotificationRecord;

/** Outcome of processing an auth-email webhook (recorder result). */
export type RecordAuthEmailResult =
  | { outcome: 'recorded'; record: NotificationRecord } // a new send row created + marked sent (AC-1/AC-2)
  | { outcome: 'duplicate'; record: NotificationRecord } // redelivered webhook, no-op (AC-4/EDGE-3)
  | { outcome: 'ignored' }; // email_action_type not recorded in v1 (only signup/verification)
