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
// us_booking_confirmation_email [layer=be] — the §M+3.4 no-double-fire golden
// race (EDGE-4): two cron workers poll the SAME due reminder at once. With
// FOR UPDATE SKIP LOCKED + the status predicate + the unique dedupe_key, exactly
// one worker must claim + send; the other claims nothing. REAL parallel
// transactions against the LIVE dev DB (a mock would run serially and always
// pass). Resend is mocked; booking state stubbed valid. Cleaned up in afterAll.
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
const HOUR = 60 * 60 * 1000;

beforeAll(async () => {
  sql = makeSql(6);
  const email = `bkrace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  mother = await seedAuthUser(sql, email);
  createdUserIds.add(mother);
}, 60_000);

afterAll(async () => {
  const bids = [...createdBookingIds];
  if (bids.length) {
    await sql`delete from public.audit_log where entity = 'notifications' and entity_id in (
      select id from public.notifications where dedupe_key like any(${sql.array(
        bids.map((b) => 'booking_reminder:' + b),
      )}))`;
    await sql`delete from public.notifications where dedupe_key like any(${sql.array(
      bids.map((b) => 'booking_reminder:' + b),
    )})`;
    await sql`delete from public.scheduled_notifications where booking_id in ${sql(bids)}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('edge4_two workers poll the same due reminder ⇒ exactly one fires (EDGE-4)', () => {
  it('edge4_only one worker claims + sends; exactly one reminder row + one send', async () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    const startAt = new Date(now.getTime() + 2 * HOUR).toISOString();
    const fireAt = new Date(now.getTime() - 1000).toISOString();
    const bookingId = crypto.randomUUID();
    createdBookingIds.add(bookingId);
    const dedupe = reminderDedupeKey(bookingId);
    const payload = {
      serviceName: 'Haircut',
      providerName: 'Nino',
      roomName: 'Room 1',
      startAt,
      endAt: new Date(new Date(startAt).getTime() + HOUR).toISOString(),
      type: 'appointment',
    };
    const [seededRow] = await sql<{ id: string }[]>`
      insert into public.scheduled_notifications
        (kind, booking_id, mother_id, to_email, fire_at, status, dedupe_key, payload)
      values ('booking_reminder', ${bookingId}, ${mother}, 'mother@example.com',
              ${fireAt}, 'pending', ${dedupe}, ${sql.json(payload)})
      returning id`;
    const seededId = seededRow!.id;

    const reader: BookingStateReader = { read: async () => ({ status: 'booked', startAt }) };
    // Two independent workers, each with its OWN db client (own connection pool),
    // firing in parallel — a genuine two-worker race, not a serial loop.
    const workerA = new BookingNotificationsService(
      createDbClient(),
      new MockSender(),
      reader,
      fixedClock(now),
    );
    const senderB = new MockSender();
    const workerB = new BookingNotificationsService(createDbClient(), senderB, reader, fixedClock(now));
    const senderA = (workerA as unknown as { email: MockSender }).email;

    const [resA, resB] = await Promise.all([
      workerA.fireDueReminders(),
      workerB.fireDueReminders(),
    ]);

    // Exactly one worker claimed the row (the other's poll returned no rows —
    // FOR UPDATE SKIP LOCKED + the status predicate let only one claim it).
    const claimsA = resA.filter((r) => r.scheduledId === seededId).length;
    const claimsB = resB.filter((r) => r.scheduledId === seededId).length;
    expect(claimsA + claimsB).toBe(1);

    // Exactly one send across both workers.
    const totalSends = senderA.sends.length + senderB.sends.length;
    expect(totalSends).toBe(1);

    // Exactly one reminder NOTIFICATIONS row, marked sent; scheduled row fired.
    const notif = await sql`select id, status from public.notifications where dedupe_key = ${dedupe}`;
    expect(notif).toHaveLength(1);
    expect(notif[0]!.status).toBe('sent');
    const sched = await sql`select status from public.scheduled_notifications where booking_id = ${bookingId}`;
    expect(sched[0]!.status).toBe('fired');
  });
});
