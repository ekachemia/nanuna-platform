import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { LineItemsService } from '../billing/line-items.service.js';
import type { CustodyReleasedEvent } from './dto/release.dto.js';
import {
  billedGelTetri,
  childcareRateTetri,
  formatMeteredDuration,
  meterMinutes,
} from './metering.js';

/** The custody row fields metering reads/guards (authoritative timestamps). */
interface MeterableCustodyRow {
  id: string;
  visit_id: string;
  child_id: string;
  check_in_at: Date;
  check_out_at: Date | null;
  child_name: string | null;
}

/** Outcome of one metering attempt (for tests + observability, never HTTP). */
export type MeterResult =
  | { status: 'metered'; custodyId: string; meteredMinutes: number; billedGel: number }
  | { status: 'already_metered'; custodyId: string } // idempotent / concurrent loser
  | { status: 'skipped'; custodyId: string; reason: 'bad_timestamps' | 'not_found' };

/**
 * us_childcare_metering — the C7 half of the §1 design fact: the CUSTODY_RECORD
 * that is the safety chain of custody is also the childcare meter. HEADLESS
 * (UX DL-1): triggered by the in-process childcare.custody.released event from
 * us_child_release, it computes the metered charge EXACTLY ONCE (§M+3.4) off the
 * authoritative check_in_at/check_out_at timestamps and posts it as a `childcare`
 * LINE_ITEM on the mother's open visit (billing-owned, D-3/Flow 2).
 *
 * Exactly-once is guarded at TWO layers, both at the DB:
 *   1. childcare side — a guarded UPDATE `WHERE metered_minutes IS NULL` fills the
 *      metered value once; a concurrent/retried event finds rowCount=0 and stops
 *      (no recompute), so the metered_minutes/billed_gel on the custody row are
 *      written a single time (AC-1, EDGE-1).
 *   2. billing side — LineItemsService.consumeCustodyReleased de-dupes on
 *      (visit_id, custody_id) via the partial-unique index line_items_event_dedupe
 *      (§M+3.4): INSERT ... ON CONFLICT DO NOTHING makes any redelivery a clean
 *      no-op — exactly one childcare line item + one money audit per custody record.
 *
 * The metered value comes from ONLY the authoritative timestamps and the
 * configured rate (never a client-supplied duration — threat model). Bad/missing
 * timestamps ⇒ NO charge, a metering_skipped audit, never a zero/negative line
 * item (EDGE-4). Each released custody record meters independently ⇒ one metered
 * value + one line item per child (AC-4).
 */
@Injectable()
export class ChildcareMeteringService {
  private readonly logger = new Logger(ChildcareMeteringService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly lineItems: LineItemsService,
  ) {}

  /**
   * Meter one released custody record and post its childcare charge. Idempotent:
   * safe to call any number of times for the same event (retry / bus fan-out) —
   * the metered value is computed once and exactly one line item is posted.
   *
   * All inputs but the raw event ids are derived server-side from the custody row;
   * check_in_at/check_out_at are re-read from the DB (the authoritative source),
   * NOT taken from the event payload — the event only names WHICH record to meter.
   */
  async meterReleased(event: CustodyReleasedEvent): Promise<MeterResult> {
    const rate = childcareRateTetri();

    // Step 1 — compute-once transaction (§M+3.4). Re-read the authoritative
    // timestamps under the guarded UPDATE so metering never trusts the event's
    // copy. Returns the metered row iff THIS call was the one that filled it.
    const outcome = await this.db.transaction(async (tx) => {
      const rows = (await tx.execute(sql`
        SELECT c.id, c.visit_id, c.child_id, c.check_in_at, c.check_out_at,
               ch.name AS child_name
        FROM public.custody_records c
        LEFT JOIN public.children ch ON ch.id = c.child_id
        WHERE c.id = ${event.custodyId}
      `)) as unknown as MeterableCustodyRow[];
      const custody = rows[0];
      if (!custody) {
        return { status: 'skipped' as const, custodyId: event.custodyId, reason: 'not_found' as const };
      }

      // EDGE-4 timestamp guard — never bill from missing/non-monotonic times.
      const checkIn = custody.check_in_at ? new Date(custody.check_in_at) : null;
      const checkOut = custody.check_out_at ? new Date(custody.check_out_at) : null;
      if (!checkIn || !checkOut || checkOut.getTime() < checkIn.getTime()) {
        // §M+2 data-integrity audit — produce NO charge, record why.
        await this.audit(tx, custody.id, 'childcare.metering_skipped', null, {
          childId: custody.child_id,
          reason: 'bad_timestamps',
          checkInAt: checkIn ? checkIn.toISOString() : null,
          checkOutAt: checkOut ? checkOut.toISOString() : null,
        });
        return {
          status: 'skipped' as const,
          custodyId: custody.id,
          reason: 'bad_timestamps' as const,
        };
      }

      const minutes = meterMinutes(checkIn, checkOut);
      const billed = billedGelTetri(minutes, rate);

      // Guarded compute-once UPDATE (AC-1, EDGE-1). rowCount=0 ⇒ already metered by
      // a prior/concurrent event: no recompute, no re-bill.
      const updated = (await tx.execute(sql`
        UPDATE public.custody_records
        SET metered_minutes = ${minutes},
            billed_gel = ${(billed / 100).toFixed(2)},
            updated_at = now()
        WHERE id = ${custody.id} AND metered_minutes IS NULL
        RETURNING id
      `)) as unknown as Array<{ id: string }>;
      if (updated.length === 0) {
        return { status: 'already_metered' as const, custodyId: custody.id };
      }

      // §M+2 money audit — the childcare charge (who/what/before→after), IN the
      // same transaction as the metered UPDATE so an audit failure rolls it back
      // (no unaudited money write). System-posted (event-driven), actor null.
      await this.audit(tx, custody.id, 'childcare.metered', { meteredMinutes: null }, {
        childId: custody.child_id,
        visitId: custody.visit_id,
        meteredMinutes: minutes,
        billedGel: billed,
        rateTetri: rate,
      });

      return {
        status: 'metered' as const,
        custodyId: custody.id,
        visitId: custody.visit_id,
        childName: custody.child_name,
        meteredMinutes: minutes,
        billedGel: billed,
      };
    });

    if (outcome.status !== 'metered') {
      return outcome;
    }

    // Step 2 — post the childcare line item on the open visit (billing owns
    // LINE_ITEMS, D-3). Idempotent on (visit_id, custody_id) via the partial-unique
    // index — a redelivery is a clean no-op (§M+3.4). Runs after the compute-once
    // commit; a concurrent event that lost the guarded UPDATE never reaches here.
    const label = outcome.childName ? `Childcare — ${outcome.childName}` : 'Childcare';
    await this.lineItems.consumeCustodyReleased({
      type: 'childcare.custody.released',
      visitId: outcome.visitId,
      custodyId: outcome.custodyId,
      billedGel: outcome.billedGel,
      description: `${label}, ${formatMeteredDuration(outcome.meteredMinutes)}`,
    });

    return {
      status: 'metered',
      custodyId: outcome.custodyId,
      meteredMinutes: outcome.meteredMinutes,
      billedGel: outcome.billedGel,
    };
  }

  /**
   * Handle the in-process childcare.custody.released event. Never throws — a
   * metering failure must not undo the committed release; it is logged for the
   * operator to reconcile. Returns void (event-bus contract).
   */
  async handleReleased(event: CustodyReleasedEvent): Promise<void> {
    try {
      const result = await this.meterReleased(event);
      this.logger.log(
        `metering ${result.status} custody=${event.custodyId} child=${event.childId}`,
      );
    } catch (err) {
      this.logger.error(
        `metering FAILED custody=${event.custodyId} child=${event.childId}: ${String(err)}`,
      );
    }
  }

  /**
   * Write one audit_log row (§M+2). System-posted (actor null): metering is
   * event-driven, not an operator action. before/after carry only redacted
   * money/status context — no sensitive child data on this path.
   */
  private async audit(
    tx: Database,
    custodyId: string,
    action: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
  ): Promise<void> {
    const beforeJson = before === null ? null : JSON.stringify(before);
    const afterJson = JSON.stringify(after);
    await tx.execute(sql`
      INSERT INTO public.audit_log
        (actor_user_id, action, entity, entity_id, before, after)
      VALUES
        (NULL, ${action}, 'custody_records', ${custodyId},
         ${beforeJson}::jsonb, ${afterJson}::jsonb)
    `);
  }
}
