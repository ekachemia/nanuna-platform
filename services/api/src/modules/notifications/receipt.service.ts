import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { lineItems } from '../../db/schema/line-items.js';
import { notifications } from '../../db/schema/notifications.js';
import { users } from '../../db/schema/users.js';
import { visits } from '../../db/schema/visits.js';
import {
  type BillingVisitSettledEvent,
  type LineItemType,
  type ReceiptLineItem,
  type ReceiptModel,
  receiptDedupeKeyFor,
  type SettlementReceiptOutcome,
} from './dto/receipt.dto.js';
import { EMAIL_SENDER, type EmailSender } from './email/email-sender.js';
import { renderSettlementReceipt } from './receipt.renderer.js';

/**
 * ReceiptService — the settlement-receipt SENDER (us_receipt_email).
 *
 * Consumes billing.visit.settled (emitted by us_close_visit on closed → settled;
 * MVP desk mark-paid, Wave 2 wallet auto-charge — SAME event, D-5). Renders an
 * itemized, VAT-inclusive receipt in GEL (₾) and sends it via the EmailSender port
 * (Resend). Records one public.notifications row (kind=settlement_receipt) + an
 * AUDIT_LOG entry on send.
 *
 * Idempotency (D-3, DB-enforced): dedupe_key = 'settlement_receipt:<visit_id>' with
 * a UNIQUE index. INSERT ... ON CONFLICT (dedupe_key) DO NOTHING means a redelivered
 * or concurrently-processed settled event is a no-op — exactly one receipt per visit
 * (AC-5, EDGE-3), mirroring §M+3.4 exactly-once on the charge itself.
 *
 * The recipient is OWNER-AUTHORITATIVE (BLOCKING FIX F-2/F-3): to_email is read from
 * public.users by the VISIT'S mother_id, never from an event field — a malformed or
 * forged event can never address financial PII to the wrong mother. Money is integer
 * TETRI; the displayed amount is the authoritative VISITS.total_gel / amount_gel
 * value FORMATTED as `₾ = tetri / 100` (F-1) — value verbatim (OOS-1), only the
 * format transforms. A delivery failure records status=failed and NEVER mutates the
 * visit/payment state — settlement is billing-owned (AC-4, NFR-1).
 */
@Injectable()
export class ReceiptService {
  private readonly logger = new Logger(ReceiptService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
  ) {}

  /**
   * AC-1/AC-2/AC-3/AC-4/AC-5, EDGE-1/2/3/5. Handle one billing.visit.settled event.
   *
   * Path:
   *   1. Idempotent INSERT of the receipt row (queued) via ON CONFLICT (dedupe_key)
   *      DO NOTHING — the de-dupe guarantee. No inserted row ⇒ duplicate event ⇒
   *      no-op, stop (AC-5, EDGE-3).
   *   2. Read the SETTLED visit + owner-authoritative recipient (users.email by the
   *      visit's mother_id, F-2). If the visit is not 'settled' ⇒ skip defensively
   *      (EDGE-1); the row is swept to failed so it never dangles.
   *   3. Read the NON-VOIDED line items (voided_at IS NULL, AC-3), grouped by type,
   *      and render the itemized VAT-inclusive receipt (formatGel, F-1).
   *   4. Send via the EmailSender port (idempotency key = dedupe_key). On accept ⇒
   *      status=sent + AUDIT_LOG notification.settlement_receipt.sent (no card/token),
   *      in ONE transaction (§M+2). On reject/timeout/bounce ⇒ status=failed +
   *      failure_reason; the visit stays settled regardless (AC-4, EDGE-2/EDGE-5).
   */
  async handleVisitSettled(event: BillingVisitSettledEvent): Promise<SettlementReceiptOutcome> {
    const dedupeKey = receiptDedupeKeyFor(event.visitId);

    // Step 1 — idempotent insert (queued). ON CONFLICT DO NOTHING is the dedupe
    // guarantee; a redelivered/concurrent settled event returns no inserted row.
    // to_email is left blank here and filled after the owner-authoritative read-back.
    const inserted = await this.db
      .insert(notifications)
      .values({
        motherId: event.motherId,
        kind: 'settlement_receipt',
        toEmail: '', // placeholder; replaced by the owner-authoritative address below
        status: 'queued',
        dedupeKey,
      })
      .onConflictDoNothing({ target: notifications.dedupeKey })
      .returning();

    if (inserted.length === 0) {
      // Duplicate settled event ⇒ no-op (AC-5, EDGE-3). Return the existing row.
      const [existing] = await this.db
        .select({ id: notifications.id })
        .from(notifications)
        .where(eq(notifications.dedupeKey, dedupeKey));
      return { outcome: 'duplicate', notificationId: existing!.id };
    }

    const row = inserted[0]!;

    try {
      // Step 2 — read the settled snapshot + OWNER-AUTHORITATIVE recipient. The
      // recipient email is derived from the VISIT'S mother_id (the owning tenant),
      // never from the event (F-2). Scope the read-back by visit_id.
      const [visit] = await this.db
        .select({
          id: visits.id,
          motherId: visits.motherId,
          status: visits.status,
          totalGel: visits.totalGel,
        })
        .from(visits)
        .where(eq(visits.id, event.visitId));

      if (!visit) {
        return await this.markFailed(row.id, 'visit not found for settled event');
      }

      // EDGE-1 — defensively, only render for a genuinely settled visit. The event
      // should fire only on closed → settled, but never send for a non-settled read.
      if (visit.status !== 'settled') {
        return await this.markFailed(row.id, `visit not settled (status=${visit.status})`);
      }

      const [owner] = await this.db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, visit.motherId)); // owner-authoritative recipient (F-2)

      if (!owner?.email) {
        return await this.markFailed(row.id, 'recipient email not found for visit owner');
      }
      const toEmail = owner.email;

      // Step 3 — read NON-VOIDED line items (AC-3), scoped by visit_id, ordered for
      // deterministic rendering. Money is integer tetri (read verbatim, OOS-1).
      const items = await this.db
        .select({
          type: lineItems.type,
          description: lineItems.description,
          amountGel: lineItems.amountGel,
        })
        .from(lineItems)
        .where(and(eq(lineItems.visitId, visit.id), isNull(lineItems.voidedAt)))
        .orderBy(asc(lineItems.createdAt));

      const receiptLineItems: ReceiptLineItem[] = items.map((li) => ({
        type: li.type as LineItemType,
        description: li.description,
        amountTetri: li.amountGel,
      }));

      // Render-time sanity check (RISK-1 / OOS-1 safeguard): the summed non-voided
      // amounts should equal the authoritative total. On mismatch, log but STILL
      // render the authoritative VISITS.total_gel — money is billing's.
      const sum = receiptLineItems.reduce((acc, li) => acc + li.amountTetri, 0);
      if (sum !== visit.totalGel) {
        this.logger.warn(
          `receipt sum ${sum} != visit.total_gel ${visit.totalGel} for visit ${visit.id}; ` +
            `rendering authoritative total`,
        );
      }

      const model: ReceiptModel = {
        visitId: visit.id,
        motherId: visit.motherId,
        toEmail,
        lineItems: receiptLineItems,
        totalTetri: visit.totalGel, // authoritative value; FORMAT divides by 100 (F-1)
        currency: 'GEL',
      };
      const rendered = renderSettlementReceipt(model);

      // Persist the owner-authoritative recipient on the row before sending.
      await this.db
        .update(notifications)
        .set({ toEmail, updatedAt: new Date() })
        .where(eq(notifications.id, row.id));

      // Step 4 — send via the port (idempotency key = dedupe_key). A reject/timeout/
      // bounce throws and is caught below → status=failed (AC-4, EDGE-2/EDGE-5).
      await this.emailSender.send({
        to: toEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: dedupeKey,
      });

      // Mark sent + audit in ONE transaction (§M+2) — an audit failure rolls back the
      // status flip. The audit records recipient + entity only; NEVER card/token
      // values (only the mother's own charge data is ever handled here).
      const sentAt = new Date();
      await this.db.transaction(async (tx) => {
        await tx
          .update(notifications)
          .set({ status: 'sent', sentAt, updatedAt: sentAt })
          .where(eq(notifications.id, row.id));

        await tx.insert(auditLog).values({
          actorUserId: null, // actor = system (no fake system user — audit-log skill)
          action: 'notification.settlement_receipt.sent',
          entity: 'notifications',
          entityId: row.id,
          before: { status: 'queued' },
          after: {
            status: 'sent',
            kind: 'settlement_receipt',
            visitId: visit.id,
            motherId: visit.motherId,
            toEmail,
            sentAt: sentAt.toISOString(),
          },
        });
      });

      return { outcome: 'sent', notificationId: row.id };
    } catch (err) {
      // AC-4 / EDGE-2 / EDGE-5 — a send reject/timeout/bounce (or a read/render
      // error) marks the row failed for retry visibility. Settlement is NEVER
      // reversed — this module never writes visit/payment state (OOS-1, NFR-1).
      const reason = err instanceof Error ? err.message : 'receipt send error';
      return await this.markFailed(row.id, reason);
    }
  }

  /**
   * Sweep a receipt row to failed with a reason (never dangling; never mutates the
   * visit). Best-effort — a sweep failure is logged, not thrown, so the caller's
   * outcome is still returned.
   */
  private async markFailed(
    notificationId: string,
    failureReason: string,
  ): Promise<SettlementReceiptOutcome> {
    try {
      await this.db
        .update(notifications)
        .set({ status: 'failed', failureReason, updatedAt: new Date() })
        .where(eq(notifications.id, notificationId));
    } catch (sweepErr) {
      this.logger.error(
        `failed to sweep notification ${notificationId} to failed: ${
          sweepErr instanceof Error ? sweepErr.message : String(sweepErr)
        }`,
      );
    }
    return { outcome: 'failed', notificationId, failureReason };
  }
}
