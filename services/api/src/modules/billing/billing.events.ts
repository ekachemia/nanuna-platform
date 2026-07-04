import { Injectable, Logger } from '@nestjs/common';
import type { BillingVisitOpenedEvent } from './dto/visit.dto.js';
import type { BillingLineItemVoidedEvent } from './dto/line-item.dto.js';
import type {
  BillingVisitClosedEvent,
  BillingVisitSettledEvent,
} from './dto/close-visit.dto.js';

/** Every event billing emits on the in-process bus seam (DEP-2/DEP-3). */
export type BillingEvent =
  | BillingVisitOpenedEvent
  | BillingVisitClosedEvent
  | BillingVisitSettledEvent;

/**
 * billing event-bus seam (DEP-2/DEP-3). Downstream consumers (payments Wave 2 on
 * billing.visit.closed; notifications us_receipt_email on billing.visit.settled)
 * are later stories; for MVP this is a no-op publisher that just logs — a real bus
 * can replace it without touching call sites. It exists as an injectable so the
 * services depend on the seam (not console), and tests can spy on `publish` to
 * assert an event fires on a REAL transition and NOT on a no-op (AC-2/D-3, EDGE-2).
 */
@Injectable()
export class BillingEventPublisher {
  private readonly logger = new Logger(BillingEventPublisher.name);

  publish(event: BillingEvent): void {
    // No-op transport for MVP: record intent only. Never throws — an event-publish
    // failure must not roll back a committed visit.
    this.logger.log(`event ${event.type} visit=${event.visitId} mother=${event.motherId}`);
  }

  /**
   * us_void_line_item — emitted on a REAL void only (never on the idempotent
   * no-op), after the void transaction commits (AC-5, EDGE-4). Never throws — an
   * event-publish failure must not roll back a committed void.
   */
  publishLineItemVoided(event: BillingLineItemVoidedEvent): void {
    this.logger.log(
      `event ${event.type} visit=${event.visitId} lineItem=${event.lineItemId} by=${event.voidedBy}`,
    );
  }
}
