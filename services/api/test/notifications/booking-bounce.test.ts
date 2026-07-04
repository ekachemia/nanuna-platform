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
import {
  BookingCreatedEvent,
  reminderDedupeKey,
} from '../../src/modules/notifications/dto/booking-notification.dto.js';

// ---------------------------------------------------------------------------
// us_booking_confirmation_email [layer=be] — EDGE-5: hard bounce / invalid
// recipient. The provider reports the address undeliverable → the NOTIFICATIONS
// row is recorded status=failed WITH the bounce reason, and is NOT retried
// indefinitely. Resend is MOCKED (rejects with a bounce error). Against the LIVE
// dev DB; every seeded row cleaned up.
//
// Gap filled by the verify engine: EDGE-1 covers a transient timeout (which
// requeues the reminder with backoff); EDGE-5 is a DISTINCT failure class — a hard
// bounce that terminates. Equivalence-partitioning heuristic: "send rejected" is
// not one class but two (transient → retry; permanent → terminal). This asserts
// the permanent-failure class.
//   EDGE-5  confirmation hard bounce ⇒ NOTIFICATIONS failed + failure_reason
//           captured; no scheduled retry row is created for the confirmation
//           (confirmations are one-shot); the failure_reason is persisted for
//           operator visibility (AC-3).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let mother: string;
const createdBookingIds = new Set<string>();
const createdUserIds = new Set<string>();

const BOUNCE_MSG = 'resend send rejected: recipient address is undeliverable (hard bounce)';

/** A sender that always rejects with a hard-bounce error (invalid recipient). */
class BouncingSender implements EmailSender {
  public calls = 0;
  async send(_input: SendEmailInput): Promise<never> {
    this.calls += 1;
    throw new Error(BOUNCE_MSG);
  }
}
const fixedClock = (at: Date): Clock => ({ now: () => at });
const NO_READER: BookingStateReader = { read: async () => null };
const HOUR = 60 * 60 * 1000;

function svcWith(sender: EmailSender, clock: Clock) {
  return new BookingNotificationsService(createDbClient(), sender, NO_READER, clock);
}

function event(over: { start_at: string; booking_id?: string }): BookingCreatedEvent {
  const bookingId = over.booking_id ?? crypto.randomUUID();
  createdBookingIds.add(bookingId);
  return BookingCreatedEvent.parse({
    booking_id: bookingId,
    mother_id: mother,
    to_email: 'undeliverable@example.com',
    service_name: 'Haircut',
    provider_name: 'Nino',
    room_name: 'Room 1',
    start_at: over.start_at,
    end_at: new Date(new Date(over.start_at).getTime() + HOUR).toISOString(),
    type: 'appointment',
  });
}

async function confRow(bookingId: string) {
  const rows = await sql`select id, status, failure_reason
                         from public.notifications
                         where dedupe_key = ${'booking_confirmation:' + bookingId}`;
  return rows[0];
}

beforeAll(async () => {
  sql = makeSql(4);
  const email = `bkbounce_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  mother = await seedAuthUser(sql, email);
  createdUserIds.add(mother);
}, 60_000);

afterAll(async () => {
  const bids = [...createdBookingIds];
  if (bids.length) {
    await sql`delete from public.notifications where dedupe_key like any(${sql.array(
      bids.flatMap((b) => ['booking_confirmation:' + b, 'booking_reminder:' + b]),
    )})`;
    await sql`delete from public.scheduled_notifications where booking_id in ${sql(bids)}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('edge5_hard bounce / invalid recipient ⇒ failed + reason, not retried indefinitely (EDGE-5)', () => {
  it('edge5_confirmation hard bounce records status=failed with the bounce reason', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const sender = new BouncingSender();
    const res = await svcWith(sender, fixedClock(now)).handleBookingCreated(
      event({ start_at: startAt }),
    );

    expect(res.outcome).toBe('processed');
    const bookingId = [...createdBookingIds].at(-1)!;
    const row = await confRow(bookingId);
    expect(row).toBeTruthy();
    expect(row!.status).toBe('failed');
    expect(row!.failure_reason).toContain('bounce');
    // The confirmation is a one-shot send — exactly one attempt, no retry loop.
    expect(sender.calls).toBe(1);
  });

  it('edge5_a redelivered event after a bounce does NOT re-attempt the send (dedupe holds)', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const bookingId = crypto.randomUUID();
    createdBookingIds.add(bookingId);
    const sender = new BouncingSender();
    const svc = svcWith(sender, fixedClock(now));

    const first = await svc.handleBookingCreated(event({ booking_id: bookingId, start_at: startAt }));
    expect(first.outcome).toBe('processed');
    expect(sender.calls).toBe(1);

    // Duplicate delivery of the same event: the persisted dedupe row makes it a
    // no-op — the bounced address is NOT hammered with a fresh send (not retried
    // indefinitely, EDGE-5 / AC-6).
    const second = await svc.handleBookingCreated(event({ booking_id: bookingId, start_at: startAt }));
    expect(second.outcome).toBe('duplicate');
    expect(sender.calls).toBe(1); // still one — no second attempt

    const row = await confRow(bookingId);
    expect(row!.status).toBe('failed');
  });

  it('edge5_the bounced booking still scheduled its reminder (schedule precedes the send)', async () => {
    // The reminder row is inserted BEFORE the confirmation send, so a bounced
    // confirmation does not lose the reminder schedule. Fire-time re-validation +
    // dedupe still govern the reminder; this asserts the schedule survives.
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const bookingId = crypto.randomUUID();
    createdBookingIds.add(bookingId);
    const sender = new BouncingSender();
    await svcWith(sender, fixedClock(now)).handleBookingCreated(
      event({ booking_id: bookingId, start_at: startAt }),
    );

    const sched = await sql`select status, dedupe_key from public.scheduled_notifications
                            where booking_id = ${bookingId}`;
    expect(sched).toHaveLength(1);
    expect(sched[0]!.status).toBe('pending');
    expect(sched[0]!.dedupe_key).toBe(reminderDedupeKey(bookingId));
  });
});
