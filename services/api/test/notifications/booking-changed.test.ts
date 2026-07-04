import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import {
  BookingNotificationsService,
  type BookingStateReader,
  type Clock,
} from '../../src/modules/notifications/booking-notifications.service.js';
import type { EmailSender, SendEmailInput } from '../../src/modules/notifications/resend.client.js';
import { reminderDedupeKey } from '../../src/modules/notifications/dto/booking-notification.dto.js';

// ---------------------------------------------------------------------------
// us_booking_confirmation_email [layer=be] — AC-4 / EDGE-2 via the CANCEL /
// RESCHEDULE EVENT path (handleBookingChanged), against the LIVE dev DB.
//
// Gap filled by the verify engine: the reminder-worker tests already cover AC-4
// via fire-time re-validation, but the event-driven suppression/reschedule path
// (scheduling.booking.cancelled / .updated → handleBookingChanged) — the PRIMARY
// AC-4 mechanism, belt-and-braces with re-validation — had no test. This exercises
// the three legal transitions of that handler (state-transition heuristic):
//   AC-4    new_status=cancelled  ⇒ pending reminder → suppressed
//   AC-4    new_status=no_show    ⇒ pending reminder → suppressed
//   EDGE-2  new_start_at ≥ 2h out ⇒ fire_at updated to new_start − 2h (still pending)
//   EDGE-2  new_start_at < 2h out ⇒ pending reminder → suppressed
// Plus the negative case: a change event for a booking with NO pending reminder
// (already fired/suppressed) is a no-op — it does not resurrect a terminal row.
//
// Resend is MOCKED; booking-state reader is unused here (event-driven path).
// Every seeded row is cleaned up.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let mother: string;
const createdBookingIds = new Set<string>();
const createdUserIds = new Set<string>();

class MockSender implements EmailSender {
  public readonly sends: SendEmailInput[] = [];
  async send(input: SendEmailInput) {
    this.sends.push(input);
    return { id: `mock_${this.sends.length}` };
  }
}
const fixedClock = (at: Date): Clock => ({ now: () => at });
const NO_READER: BookingStateReader = { read: async () => null };
const HOUR = 60 * 60 * 1000;

function svcWith(clock: Clock) {
  return new BookingNotificationsService(createDbClient(), new MockSender(), NO_READER, clock);
}

/** Insert a pending reminder with an explicit status; returns id + dedupe + bookingId. */
async function seedReminder(opts: {
  startAt: string;
  fireAt: string;
  status?: string;
}): Promise<{ id: string; bookingId: string; dedupe: string }> {
  const bookingId = crypto.randomUUID();
  createdBookingIds.add(bookingId);
  const dedupe = reminderDedupeKey(bookingId);
  const payload = {
    serviceName: 'Haircut',
    providerName: 'Nino',
    roomName: 'Room 1',
    startAt: opts.startAt,
    endAt: new Date(new Date(opts.startAt).getTime() + HOUR).toISOString(),
    type: 'appointment',
  };
  const [row] = await sql<{ id: string }[]>`
    insert into public.scheduled_notifications
      (kind, booking_id, mother_id, to_email, fire_at, status, dedupe_key, payload)
    values ('booking_reminder', ${bookingId}, ${mother}, 'mother@example.com',
            ${opts.fireAt}, ${opts.status ?? 'pending'}, ${dedupe}, ${sql.json(payload)})
    returning id`;
  return { id: row!.id, bookingId, dedupe };
}

async function schedRow(id: string): Promise<{ status: string; fire_at: string }> {
  const [r] = await sql`select status, fire_at from public.scheduled_notifications where id = ${id}`;
  return { status: r!.status as string, fire_at: new Date(r!.fire_at as string).toISOString() };
}

beforeAll(async () => {
  sql = makeSql(4);
  const email = `bkchg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  mother = await seedAuthUser(sql, email);
  createdUserIds.add(mother);
}, 60_000);

afterAll(async () => {
  const bids = [...createdBookingIds];
  if (bids.length) {
    await sql`delete from public.scheduled_notifications where booking_id in ${sql(bids)}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('ac4_event_cancel/no_show ⇒ pending reminder suppressed (AC-4)', () => {
  it('ac4_event_cancelled event suppresses the pending reminder', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const fireAt = new Date(new Date(startAt).getTime() - 2 * HOUR).toISOString();
    const seeded = await seedReminder({ startAt, fireAt });

    await svcWith(fixedClock(now)).handleBookingChanged({
      booking_id: seeded.bookingId,
      new_status: 'cancelled',
    });

    expect((await schedRow(seeded.id)).status).toBe('suppressed');
  });

  it('ac4_event_no_show event suppresses the pending reminder', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const fireAt = new Date(new Date(startAt).getTime() - 2 * HOUR).toISOString();
    const seeded = await seedReminder({ startAt, fireAt });

    await svcWith(fixedClock(now)).handleBookingChanged({
      booking_id: seeded.bookingId,
      new_status: 'no_show',
    });

    expect((await schedRow(seeded.id)).status).toBe('suppressed');
  });
});

describe('edge2_event_reschedule updates or suppresses fire_at (EDGE-2)', () => {
  it('edge2_event_moved still ≥2h out ⇒ fire_at updated to new_start − 2h, still pending', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const fireAt = new Date(new Date(startAt).getTime() - 2 * HOUR).toISOString();
    const seeded = await seedReminder({ startAt, fireAt });

    // moved later — new start is 8h out (still ≥ 2h).
    const newStart = new Date(now.getTime() + 8 * HOUR).toISOString();
    await svcWith(fixedClock(now)).handleBookingChanged({
      booking_id: seeded.bookingId,
      new_start_at: newStart,
    });

    const row = await schedRow(seeded.id);
    expect(row.status).toBe('pending');
    const expectedFire = new Date(new Date(newStart).getTime() - 2 * HOUR).getTime();
    expect(new Date(row.fire_at).getTime()).toBe(expectedFire);
  });

  it('edge2_event_moved into the 2h window ⇒ suppressed, never fired for old time', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const fireAt = new Date(new Date(startAt).getTime() - 2 * HOUR).toISOString();
    const seeded = await seedReminder({ startAt, fireAt });

    // moved earlier — new start is only 30m away (inside the 2h window).
    const newStart = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    await svcWith(fixedClock(now)).handleBookingChanged({
      booking_id: seeded.bookingId,
      new_start_at: newStart,
    });

    expect((await schedRow(seeded.id)).status).toBe('suppressed');
  });
});

describe('ac4_event_change event for a non-pending reminder is a no-op (state-transition guard)', () => {
  it('ac4_event_a cancel event does NOT resurrect an already-fired reminder', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const fireAt = new Date(new Date(startAt).getTime() - 2 * HOUR).toISOString();
    // Already terminal: fired.
    const seeded = await seedReminder({ startAt, fireAt, status: 'fired' });

    await svcWith(fixedClock(now)).handleBookingChanged({
      booking_id: seeded.bookingId,
      new_status: 'cancelled',
    });

    // The status='pending' predicate on the update means a terminal row is untouched.
    expect((await schedRow(seeded.id)).status).toBe('fired');
  });
});
