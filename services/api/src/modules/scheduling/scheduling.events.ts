import { Injectable, Logger } from '@nestjs/common';
import type { SchedulingBookingCreatedEvent } from './dto/booking.dto.js';

/**
 * scheduling event-bus seam (DEP-5). Downstream consumers — billing (the `service`
 * LINE_ITEM at render, OOS-3) and notifications (the confirmation/reminder email,
 * OOS-4) — are later stories; for MVP this is a no-op publisher that just logs, so a
 * real bus can replace it without touching call sites. It exists as an injectable so
 * the service depends on the seam (not console), and tests can spy on `publish` to
 * assert scheduling.booking.created fires on a genuine create (AC-1).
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
}
