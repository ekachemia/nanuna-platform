import { Injectable, Logger } from '@nestjs/common';
import type { BillingVisitOpenedEvent } from './dto/visit.dto.js';
import type { BillingLineItemVoidedEvent } from './dto/line-item.dto.js';

/**
 * billing event-bus seam (DEP-2). Downstream consumers (payments/notifications)
 * are later stories; for MVP this is a no-op publisher that just logs — a real
 * bus can replace it without touching call sites. It exists as an injectable so
 * the service depends on the seam (not console), and tests can spy on `publish`
 * to assert the event fires on a NEW open and NOT on reuse (AC-2/D-3).
 */
@Injectable()
export class BillingEventPublisher {
  private readonly logger = new Logger(BillingEventPublisher.name);

  publish(event: BillingVisitOpenedEvent): void {
    // No-op transport for MVP: record intent only (DEP-2). Never throws — an
    // event-publish failure must not roll back a committed visit.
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
