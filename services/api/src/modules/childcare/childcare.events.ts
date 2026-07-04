import { Injectable, Logger, Optional } from '@nestjs/common';
import type { CustodyCheckedInEvent } from './dto/checkin.dto.js';
import type { CustodyReleasedEvent } from './dto/release.dto.js';
import type { ChildcareMeteringService } from './childcare-metering.service.js';

/**
 * childcare event-bus seam. The `childcare.custody.checked_in` event is consumed
 * downstream (metering/observability) as later stories land; for MVP this is a
 * no-op publisher that just logs — a real bus can replace it without touching call
 * sites. It exists as an injectable so the service depends on the seam (not
 * console), and tests can spy on `publish` to assert the event fires per check-in.
 *
 * NO billing line item is emitted at check-in — metering happens at release
 * (us_childcare_metering, OOS-2).
 *
 * us_childcare_metering wires the release signal to the in-process metering handler
 * (ChildcareMeteringService): publishReleased fans the event out to metering, which
 * computes the metered charge EXACTLY ONCE and posts the childcare line item. The
 * dependency is @Optional so tests that construct this publisher bare (e.g. the
 * release-race test) keep the no-op-logger behavior without a metering service.
 */
@Injectable()
export class ChildcareEventPublisher {
  private readonly logger = new Logger(ChildcareEventPublisher.name);

  constructor(
    @Optional() private readonly metering: ChildcareMeteringService | null = null,
  ) {}

  publish(event: CustodyCheckedInEvent): void {
    // No-op transport for MVP: record intent only. Never throws — an event-publish
    // failure must not roll back a committed custody record.
    this.logger.log(
      `event ${event.type} custody=${event.custodyId} child=${event.childId} nanuna=${event.nanunaId}`,
    );
  }

  /**
   * Emit the release signal (us_child_release, AC-4 / D-3) that triggers
   * us_childcare_metering (computes minutes/line item exactly once, §M+3.4).
   * Emitted AFTER the release commits, exactly once per genuine release (the
   * idempotent guarded UPDATE guarantees the loser of a concurrent release never
   * reaches here — no double metering, EDGE-2). Never throws: a publish/metering
   * failure must not undo a committed release. The raw confirm token is NEVER part
   * of the event payload (§M+2 redaction).
   *
   * Dispatch to metering is fire-and-forget (the handler is itself idempotent and
   * swallows its own errors) so a release response never waits on — or fails on —
   * metering (NFR-1).
   */
  publishReleased(event: CustodyReleasedEvent): void {
    this.logger.log(
      `event ${event.type} custody=${event.custodyId} child=${event.childId} checkOut=${event.checkOutAt}`,
    );
    if (this.metering) {
      void this.metering.handleReleased(event);
    }
  }
}
