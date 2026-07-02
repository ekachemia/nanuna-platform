import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { notifications, type NotificationRow } from '../../db/schema/notifications.js';
import {
  type AuthEmailWebhookPayload,
  dedupeKeyFor,
  type NotificationRecord,
  type RecordAuthEmailResult,
} from './dto/notification.dto.js';

/**
 * notifications — the account-verification send RECORDER (us_email_verification).
 *
 * This module does NOT send the verification email — Supabase Auth sends it via
 * Resend SMTP (us_mother_signup D-3), and Supabase owns the token/link. This
 * service is driven by the Supabase Auth Send-Email webhook (the real producer)
 * and records a public.notifications row (kind=email_verification) + an AUDIT_LOG
 * entry so support/audit (§M+2) have one ledger of "did the verification email go
 * out?". It never calls Resend and never holds the token (tech.md D-1).
 *
 * Idempotency (D-2, DB-enforced): dedupe_key = 'email_verification:<user_id>:<sent_at>'
 * with a UNIQUE index. INSERT ... ON CONFLICT (dedupe_key) DO NOTHING means a
 * redelivered webhook (same sent_at) is a no-op (AC-4/EDGE-3), while a genuine
 * resend (new sent_at) creates a new historical row (AC-5). Correct under
 * concurrent duplicate processing (NFR-2) because the guarantee is the unique
 * index, not an app-level check.
 *
 * The signature is verified in the controller BEFORE this service is called; the
 * recipient (mother_id/to_email) is producer-authoritative from the signed webhook
 * — never client-supplied. The token/link is never written to notifications or
 * audit_log (§M+2). This module never mutates identity/account-verified state.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * AC-1/AC-2/AC-4/AC-5/EDGE-3. Record the verification-email send for one Supabase
   * webhook call. Only `signup` (the account-verification send) is recorded in v1;
   * other email_action_types are ignored (no row).
   *
   * Path:
   *   1. INSERT the row queued with ON CONFLICT (dedupe_key) DO NOTHING.
   *      - no row returned ⇒ a redelivered webhook for the same send ⇒ duplicate,
   *        no-op (AC-4/EDGE-3); return the existing row.
   *   2. row created ⇒ mark status=sent, sent_at=<webhook sent_at>, and write the
   *      notification.email_verification.sent AUDIT_LOG entry in the SAME
   *      transaction (§M+2) — so an audit failure rolls back the status flip.
   *
   * If the post-insert update/audit fails (the only in-scope failure, AC-3/EDGE-1),
   * the row is swept queued → failed (no dangling row) and the failure surfaced for
   * operator visibility. Identity/account state is never mutated here.
   */
  async recordAuthEmail(payload: AuthEmailWebhookPayload): Promise<RecordAuthEmailResult> {
    // v1 records only the account-verification (signup) send. recovery/email_change/
    // invite are out of scope for this recorder.
    if (payload.email_action_type !== 'signup') {
      return { outcome: 'ignored' };
    }

    const dedupeKey = dedupeKeyFor(payload.user_id, payload.sent_at);

    // Step 1 — idempotent insert (queued). ON CONFLICT DO NOTHING is the dedupe
    // guarantee; a redelivered webhook (same dedupe_key) returns no inserted row.
    const inserted = await this.db
      .insert(notifications)
      .values({
        motherId: payload.user_id,
        kind: 'email_verification',
        toEmail: payload.email,
        status: 'queued',
        dedupeKey,
      })
      .onConflictDoNothing({ target: notifications.dedupeKey })
      .returning();

    if (inserted.length === 0) {
      // Redelivered webhook for the same send ⇒ no-op (AC-4/EDGE-3). Return the
      // already-recorded row for operator visibility; do NOT record again.
      const [existing] = await this.db
        .select()
        .from(notifications)
        .where(eq(notifications.dedupeKey, dedupeKey));
      return { outcome: 'duplicate', record: this.toRecord(existing!) };
    }

    const row = inserted[0]!;
    const sentAt = new Date(payload.sent_at);

    try {
      // Step 2 — mark sent + audit, in ONE transaction (§M+2). "sent" means Supabase
      // sent the verification email (the webhook attests it), not a Resend ack (D-1).
      const updated = await this.db.transaction(async (tx) => {
        const [next] = await tx
          .update(notifications)
          .set({ status: 'sent', sentAt, updatedAt: new Date() })
          .where(eq(notifications.id, row.id))
          .returning();

        // Audit — actor = system (null; no fake system user, per audit-log skill).
        // Records recipient + entity id; NEVER the verification token (it is not in
        // the payload and never reaches this module, §M+2 / D-1).
        await tx.insert(auditLog).values({
          actorUserId: null,
          action: 'notification.email_verification.sent',
          entity: 'notifications',
          entityId: row.id,
          before: { status: 'queued' },
          after: {
            status: 'sent',
            kind: 'email_verification',
            motherId: payload.user_id,
            toEmail: payload.email,
            sentAt: sentAt.toISOString(),
          },
        });

        return next!;
      });

      return { outcome: 'recorded', record: this.toRecord(updated) };
    } catch (err) {
      // AC-3/EDGE-1 — the only in-scope failure is a DB/recorder write error. Sweep
      // the dangling queued row to failed so it is surfaced for operator retry
      // visibility; never leave it dangling, never mutate identity state. Best-effort
      // (the sweep uses its own statement so it survives the failed transaction).
      const reason = err instanceof Error ? err.message : 'recorder write error';
      try {
        await this.db
          .update(notifications)
          .set({ status: 'failed', failureReason: reason, updatedAt: new Date() })
          .where(eq(notifications.id, row.id));
      } catch (sweepErr) {
        this.logger.error(
          `failed to sweep notification ${row.id} to failed: ${
            sweepErr instanceof Error ? sweepErr.message : String(sweepErr)
          }`,
        );
      }
      throw err;
    }
  }

  /** GET /v1/notifications/:id — internal support/operator visibility (AC-3 status). */
  async getById(id: string): Promise<NotificationRecord> {
    const [row] = await this.db.select().from(notifications).where(eq(notifications.id, id));
    if (!row) throw new NotFoundException({ status: 'not_found' });
    return this.toRecord(row);
  }

  private toRecord(row: NotificationRow): NotificationRecord {
    return {
      id: row.id,
      motherId: row.motherId,
      kind: row.kind,
      toEmail: row.toEmail,
      status: row.status,
      dedupeKey: row.dedupeKey,
      sentAt: row.sentAt ? row.sentAt.toISOString() : null,
      failureReason: row.failureReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
