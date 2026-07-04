import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { bookings } from '../../db/schema/bookings.js';
import type { BookingStateReader } from './booking-notifications.service.js';

/**
 * Fire-time re-validation of scheduling state (tech.md AC-4). Reads the booking's
 * current status + start_at so a cancelled/no_show/moved booking never gets a
 * stale reminder. This is a single-table read of scheduling's own booking row (a
 * cross-service READ, NOT a cross-schema JOIN) — the notifications worker holds no
 * scheduling logic, only the current status/start to decide suppress vs send.
 */
@Injectable()
export class SchedulingBookingStateReader implements BookingStateReader {
  constructor(@Inject(DB) private readonly db: Database) {}

  async read(bookingId: string): Promise<{ status: string; startAt: string } | null> {
    const [row] = await this.db
      .select({ status: bookings.status, startAt: bookings.startAt })
      .from(bookings)
      .where(eq(bookings.id, bookingId));
    if (!row) return null;
    return { status: row.status, startAt: row.startAt.toISOString() };
  }
}
