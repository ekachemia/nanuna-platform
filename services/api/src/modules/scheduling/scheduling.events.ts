import { Injectable, Logger } from '@nestjs/common';
import type { SchedulingBookingCreatedEvent } from './dto/booking.dto.js';
import type { SchedulingBookingCancelledEvent } from './dto/booking-lifecycle.dto.js';

/**
 * scheduling event-bus seam (DEP-5). Downstream consumers — billing (the `service`
 * LINE_ITEM at render, OOS-3; the cancel/no-show fee LINE_ITEM, us_cancel_reschedule
 * OOS-1/OOS-2) and notifications (the confirmation/reminder email, OOS-4) — are later
 * stories; for MVP this is a no-op publisher that just logs, so a real bus can replace
 * it without touching call sites. It exists as an injectable so services depend on the
 * seam (not console), and tests can spy on `publish`/`publishCancelled` to assert
 * scheduling.booking.created / scheduling.booking.cancelled fire (AC-1, AC-2/AC-3).
 */
@Injectable()
export class SchedulingEventPublisher {
  private readonly logger = new Logger(SchedulingEventPublisher.name);

  publish(event: SchedulingBookingCreatedEvent): void {
    // No-op transport for MVP: record intent only (DEP-5). Never throws — an
    // event-publish failure must not roll back a committed booking.
    this.logger.log(
      `event ${event.type} booking=${event.bookingId} mother=${event.motherId}`,
    );
  }

  /**
   * Emit the fee-bearing lifecycle exit (us_cancel_reschedule DEP-5). billing consumes
   * this to create/reverse the fee LINE_ITEM (OOS-1/OOS-2). Emitted AFTER commit; never
   * throws — a publish failure must not roll back a committed cancel/no-show/reversal.
   */
  publishCancelled(event: SchedulingBookingCancelledEvent): void {
    this.logger.log(
      `event ${event.type} booking=${event.bookingId} status=${event.status} fee=${event.cancellationFeeGel ?? 'null'}`,
    );
  }
}
