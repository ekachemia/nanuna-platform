import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import {
  BookingNotificationsService,
  type BookingStateReader,
  type Clock,
  REAPER_TIMEOUT_MS,
} from '../../src/modules/notifications/booking-notifications.service.js';
import type { EmailSender, SendEmailInput } from '../../src/modules/notifications/resend.client.js';
import { reminderDedupeKey } from '../../src/modules/notifications/dto/booking-notification.dto.js';

// ---------------------------------------------------------------------------
// us_booking_confirmation_email [layer=be] — the reminder cron worker
// (claim → commit → send → confirm + reaper), against the LIVE dev DB. Resend is
// MOCKED. We insert a pending scheduled_notifications row directly and drive
// fireDueReminders / fireOne / reapStuck with a fixed clock (deterministic, no
// sleeps). booking state is STUBBED (the scheduling read is a cross-service
// contract). Every seeded row is cleaned up.
//
// Coverage:
//   AC-2   due reminder for a still-valid booking ⇒ claim → send (idempotency key
//          = dedupe) → NOTIFICATIONS booking_reminder sent + AUDIT + scheduled fired.
//   AC-3   send success records audit; the row is marked sent.
//   AC-4   cancelled/no_show booking ⇒ suppressed, never sent.
//   EDGE-2 booking moved into the 2h window ⇒ suppressed, never fired for old time.
//   EDGE-3 appointment already started ⇒ skipped, no late force-send.
//   EDGE-1 send failure ⇒ NOTIFICATIONS failed + scheduled requeued w/ backoff;
//          a retry transitions the existing row → sent (no duplicate insert).
//   BLOCKING FIX crash-after-send ⇒ reaper requeues the stuck 'sending' row; the
//          re-claim retries with the SAME idempotency key; user-visible send once;
//          end state single sent reminder + scheduled fired.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let mother: string;

const createdBookingIds = new Set<string>();
const createdUserIds = new Set<string>();

class MockSender implements EmailSender {
  public readonly sends: SendEmailInput[] = [];
  private failNext = false;
  failOnce() {
    this.failNext = true;
  }
  async send(input: SendEmailInput) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('simulated provider outage');
    }
    this.sends.push(input);
    return { id: `mock_${this.sends.length}` };
  }
}

const fixedClock = (at: Date): Clock => ({ now: () => at });
const HOUR = 60 * 60 * 1000;

function reader(state: { status: string; startAt: string } | null): BookingStateReader {
  return { read: async () => state };
}

function svcWith(sender: EmailSender, r: BookingStateReader, clock: Clock) {
  return new BookingNotificationsService(createDbClient(), sender, r, clock);
}

/** Insert a pending reminder row due at fireAt; returns its id + dedupe. */
async function seedPending(opts: {
  startAt: string;
  fireAt: string;
  bookingId?: string;
}): Promise<{ id: string; bookingId: string; dedupe: string }> {
  const bookingId = opts.bookingId ?? crypto.randomUUID();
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
            ${opts.fireAt}, 'pending', ${dedupe}, ${sql.json(payload)})
    returning id`;
  return { id: row!.id, bookingId, dedupe };
}

async function schedStatus(id: string): Promise<string> {
  const [r] = await sql`select status from public.scheduled_notifications where id = ${id}`;
  return r!.status as string;
}
async function schedFireAt(id: string): Promise<string> {
  const [r] = await sql`select fire_at from public.scheduled_notifications where id = ${id}`;
  return new Date(r!.fire_at as string).toISOString();
}
async function reminderNotif(bookingId: string) {
  return sql`select id, status, sent_at from public.notifications
             where dedupe_key = ${reminderDedupeKey(bookingId)}`;
}
async function reminderAudit(notifId: string) {
  return sql`select action from public.audit_log
             where entity = 'notifications' and entity_id = ${notifId}`;
}

beforeAll(async () => {
  sql = makeSql(4);
  const email = `bkrem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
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

describe('ac2_ac3_due reminder for a valid booking fires exactly once (AC-2, AC-3)', () => {
  it('ac2_claims, sends with idempotency key, marks sent + audit + scheduled fired', async () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    const startAt = new Date(now.getTime() + 2 * HOUR).toISOString(); // exactly 2h out, still future
    const fireAt = new Date(now.getTime() - 1000).toISOString(); // due
    const seeded = await seedPending({ startAt, fireAt });

    const sender = new MockSender();
    const svc = svcWith(sender, reader({ status: 'booked', startAt }), fixedClock(now));
    const results = await svc.fireDueReminders();

    const mine = results.find((r) => r.scheduledId === seeded.id)!;
    expect(mine.outcome).toBe('sent');

    expect(sender.sends.some((s) => s.idempotencyKey === seeded.dedupe)).toBe(true);
    const sent = sender.sends.find((s) => s.idempotencyKey === seeded.dedupe)!;
    expect(sent.html).toContain('Haircut');

    expect(await schedStatus(seeded.id)).toBe('fired');
    const notif = await reminderNotif(seeded.bookingId);
    expect(notif).toHaveLength(1);
    expect(notif[0]!.status).toBe('sent');
    const audit = await reminderAudit(notif[0]!.id as string);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe('notification.booking_reminder.sent');
  });
});

describe('ac4_cancelled/no_show booking ⇒ reminder suppressed (AC-4)', () => {
  it('ac4_a due reminder for a cancelled booking is suppressed and never sent', async () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    const startAt = new Date(now.getTime() + 2 * HOUR).toISOString();
    const fireAt = new Date(now.getTime() - 1000).toISOString();
    const seeded = await seedPending({ startAt, fireAt });

    const sender = new MockSender();
    // fire-time re-validation sees the booking cancelled.
    const svc = svcWith(sender, reader({ status: 'cancelled', startAt }), fixedClock(now));
    const results = await svc.fireDueReminders();

    const mine = results.find((r) => r.scheduledId === seeded.id)!;
    expect(mine.outcome).toBe('suppressed');
    expect(sender.sends).toHaveLength(0);
    expect(await schedStatus(seeded.id)).toBe('suppressed');
    expect(await reminderNotif(seeded.bookingId)).toHaveLength(0);
  });
});

describe('edge2_booking moved so start differs ⇒ not fired for the old time (EDGE-2)', () => {
  it('edge2_moved into the 2h window ⇒ suppressed, no send', async () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    const scheduledStart = new Date(now.getTime() + 2 * HOUR).toISOString();
    const fireAt = new Date(now.getTime() - 1000).toISOString();
    const seeded = await seedPending({ startAt: scheduledStart, fireAt });

    // Booking was moved earlier — new start is only 30m away (inside the 2h window).
    const newStart = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    const sender = new MockSender();
    const svc = svcWith(sender, reader({ status: 'booked', startAt: newStart }), fixedClock(now));
    const results = await svc.fireDueReminders();

    expect(results.find((r) => r.scheduledId === seeded.id)!.outcome).toBe('suppressed');
    expect(sender.sends).toHaveLength(0);
    expect(await schedStatus(seeded.id)).toBe('suppressed');
  });
});

describe('edge3_appointment already started ⇒ skipped, no late force-send (EDGE-3)', () => {
  it('edge3_a due reminder whose start is now in the past is skipped', async () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    const startAt = new Date(now.getTime() - 5 * 60 * 1000).toISOString(); // already started
    const fireAt = new Date(now.getTime() - 2 * HOUR).toISOString();
    const seeded = await seedPending({ startAt, fireAt });

    const sender = new MockSender();
    const svc = svcWith(sender, reader({ status: 'in_progress', startAt }), fixedClock(now));
    const results = await svc.fireDueReminders();

    expect(results.find((r) => r.scheduledId === seeded.id)!.outcome).toBe('skipped');
    expect(sender.sends).toHaveLength(0);
    expect(await schedStatus(seeded.id)).toBe('skipped');
  });
});

describe('edge1_send failure ⇒ failed + requeue w/ backoff; retry ⇒ sent (EDGE-1, AC-3)', () => {
  it('edge1_a failed send records failed + requeues, then a later poll sends once (no dup insert)', async () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    const startAt = new Date(now.getTime() + 2 * HOUR).toISOString();
    const fireAt = new Date(now.getTime() - 1000).toISOString();
    const seeded = await seedPending({ startAt, fireAt });

    const sender = new MockSender();
    sender.failOnce();
    const svc = svcWith(sender, reader({ status: 'booked', startAt }), fixedClock(now));

    const first = await svc.fireDueReminders();
    expect(first.find((r) => r.scheduledId === seeded.id)!.outcome).toBe('failed');
    // scheduled row back to pending with a bumped fire_at (backoff).
    expect(await schedStatus(seeded.id)).toBe('pending');
    expect(new Date(await schedFireAt(seeded.id)).getTime()).toBeGreaterThan(now.getTime());
    // NOTIFICATIONS row recorded failed (not dangling).
    let notif = await reminderNotif(seeded.bookingId);
    expect(notif).toHaveLength(1);
    expect(notif[0]!.status).toBe('failed');

    // Retry after the backoff — the poll clock is now past the bumped fire_at.
    const later = new Date(now.getTime() + 10 * 60 * 1000);
    const svc2 = svcWith(sender, reader({ status: 'booked', startAt }), fixedClock(later));
    const second = await svc2.fireDueReminders();
    expect(second.find((r) => r.scheduledId === seeded.id)!.outcome).toBe('sent');

    // exactly ONE notifications row for the reminder — transitioned, not re-inserted.
    notif = await reminderNotif(seeded.bookingId);
    expect(notif).toHaveLength(1);
    expect(notif[0]!.status).toBe('sent');
    expect(await schedStatus(seeded.id)).toBe('fired');
    // exactly one successful send captured.
    expect(sender.sends.filter((s) => s.idempotencyKey === seeded.dedupe)).toHaveLength(1);
  });
});

describe('crash_after_send recovery: reaper + idempotency ⇒ exactly once (BLOCKING FIX)', () => {
  it('crash_stuck sending row is reaped, re-claimed, retried with same key, user emailed once', async () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    const startAt = new Date(now.getTime() + 2 * HOUR).toISOString();
    const fireAt = new Date(now.getTime() - 1000).toISOString();
    const seeded = await seedPending({ startAt, fireAt });

    // Simulate a crash AFTER the send was accepted but BEFORE txn-2 commit:
    // the row is left in 'sending' with an old claimed_at, and the NOTIFICATIONS
    // dedupe row exists at 'sent' (Resend accepted it). This is the exact
    // crash-after-send-before-confirm state.
    const staleClaim = new Date(now.getTime() - REAPER_TIMEOUT_MS - 60_000).toISOString();
    await sql`update public.scheduled_notifications
                 set status = 'sending', claimed_at = ${staleClaim}
               where id = ${seeded.id}`;
    // The send already happened once (Resend accepted) → dedupe row is 'sent'.
    await sql`insert into public.notifications (mother_id, kind, to_email, status, dedupe_key, sent_at)
              values (${mother}, 'booking_reminder', 'mother@example.com', 'sent', ${seeded.dedupe}, now())`;

    const sender = new MockSender();
    const svc = svcWith(sender, reader({ status: 'booked', startAt }), fixedClock(now));

    // Reaper requeues the stuck 'sending' row.
    const reaped = await svc.reapStuck();
    expect(reaped).toBeGreaterThanOrEqual(1);
    expect(await schedStatus(seeded.id)).toBe('pending');

    // Next poll re-claims and processes. Because the dedupe row is already 'sent',
    // NO second send is issued to the user — the reminder is confirmed 'fired'.
    const results = await svc.fireDueReminders();
    expect(results.find((r) => r.scheduledId === seeded.id)!.outcome).toBe('sent');
    expect(sender.sends).toHaveLength(0); // user is NOT emailed a second time
    expect(await schedStatus(seeded.id)).toBe('fired');

    // End state: exactly one sent reminder row.
    const notif = await reminderNotif(seeded.bookingId);
    expect(notif).toHaveLength(1);
    expect(notif[0]!.status).toBe('sent');
  });
});
