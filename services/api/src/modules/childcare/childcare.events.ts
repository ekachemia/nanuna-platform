import { Injectable, Logger } from '@nestjs/common';
import type { CustodyCheckedInEvent } from './dto/checkin.dto.js';

/**
 * childcare event-bus seam. The `childcare.custody.checked_in` event is consumed
 * downstream (metering/observability) as later stories land; for MVP this is a
 * no-op publisher that just logs — a real bus can replace it without touching call
 * sites. It exists as an injectable so the service depends on the seam (not
 * console), and tests can spy on `publish` to assert the event fires per check-in.
 *
 * NO billing line item is emitted at check-in — metering happens at release
 * (us_childcare_metering, OOS-2).
 */
@Injectable()
export class ChildcareEventPublisher {
  private readonly logger = new Logger(ChildcareEventPublisher.name);

  publish(event: CustodyCheckedInEvent): void {
    // No-op transport for MVP: record intent only. Never throws — an event-publish
    // failure must not roll back a committed custody record.
    this.logger.log(
      `event ${event.type} custody=${event.custodyId} child=${event.childId} nanuna=${event.nanunaId}`,
    );
  }
}
