import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  confirmationDedupeKey,
  reminderDedupeKey,
} from '../../src/modules/notifications/dto/booking-notification.dto.js';

// ---------------------------------------------------------------------------
// us_booking_confirmation_email [layer=be] — confirmation on booking.created +
// reminder scheduling, against the LIVE dev DB. Resend is MOCKED (never hits the
// real API); we assert emails.send is called with the rendered template and a
// Resend Idempotency-Key = dedupe_key (tech.md D-5). A REAL auth.users mother is
// seeded so notifications.mother_id FK holds. Every seeded row is cleaned up.
//
// Coverage:
//   AC-1  booking.created ⇒ one NOTIFICATIONS booking_confirmation status=sent
//         + AUDIT_LOG + one SCHEDULED_NOTIFICATIONS reminder at start−2h.
//   AC-1  room absent ⇒ confirmation still valid (no room line).
//   AC-5  walk-in / start <2h away ⇒ confirmation sent, NO reminder row.
//   AC-6/EDGE-4  duplicate booking.created ⇒ exactly one confirmation + one
//         reminder; second event is a no-op.
//   §M+2  audit + ledger contain NO token/link value (PII = booking metadata only).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let mother: string;

const createdUserIds = new Set<string>();
const createdBookingIds = new Set<string>();

/** A mock EmailSender that records every send; never hits Resend. */
class MockSender implements EmailSender {
  public readonly sends: SendEmailInput[] = [];
  async send(input: SendEmailInput) {
    this.sends.push(input);
    return { id: `mock_${this.sends.length}` };
  }
}

const fixedClock = (at: Date): Clock => ({ now: () => at });
const NO_BOOKING_READER: BookingStateReader = { read: async () => null };

const HOUR = 60 * 60 * 1000;

function svcWith(sender: EmailSender, clock: Clock): BookingNotificationsService {
  return new BookingNotificationsService(createDbClient(), sender, NO_BOOKING_READER, clock);
}

function event(over: Partial<BookingCreatedEvent> & { start_at: string }): BookingCreatedEvent {
  const bookingId = (over.booking_id as string) ?? crypto.randomUUID();
  createdBookingIds.add(bookingId);
  return BookingCreatedEvent.parse({
    booking_id: bookingId,
    mother_id: over.mother_id ?? mother,
    to_email: over.to_email ?? 'mother@example.com',
    service_name: over.service_name ?? 'Haircut',
    provider_name: over.provider_name ?? 'Nino',
    room_name: over.room_name === undefined ? 'Room 1' : over.room_name,
    start_at: over.start_at,
    end_at: over.end_at ?? new Date(new Date(over.start_at).getTime() + HOUR).toISOString(),
    type: over.type ?? 'appointment',
  });
}

async function notifRows(bookingId: string) {
  return sql`select id, kind, status, sent_at, to_email, dedupe_key
             from public.notifications where dedupe_key like ${'%:' + bookingId}`;
}
async function schedRows(bookingId: string) {
  return sql`select id, status, fire_at, payload, dedupe_key
             from public.scheduled_notifications where booking_id = ${bookingId}`;
}
async function auditRows(notifId: string) {
  return sql`select action, entity, entity_id, actor_user_id, before, after
             from public.audit_log where entity = 'notifications' and entity_id = ${notifId}`;
}

beforeAll(async () => {
  sql = makeSql(4);
  const email = `bkconf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  mother = await seedAuthUser(sql, email);
  createdUserIds.add(mother);
}, 60_000);

afterAll(async () => {
  const bids = [...createdBookingIds];
  if (bids.length) {
    // delete audit for notifications tied to these bookings, then the rows.
    await sql`delete from public.audit_log where entity = 'notifications' and entity_id in (
      select id from public.notifications where dedupe_key like any(${sql.array(
        bids.map((b) => '%:' + b),
      )}))`;
    await sql`delete from public.notifications where dedupe_key like any(${sql.array(
      bids.map((b) => '%:' + b),
    )})`;
    await sql`delete from public.scheduled_notifications where booking_id in ${sql(bids)}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('ac1_booking created ⇒ confirmation sent + reminder scheduled (AC-1)', () => {
  it('ac1_records one sent NOTIFICATIONS row, an audit entry, and a reminder at start−2h', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString(); // 5h out ⇒ ≥2h
    const sender = new MockSender();
    const svc = svcWith(sender, fixedClock(now));

    const res = await svc.handleBookingCreated(event({ start_at: startAt }));
    expect(res.outcome).toBe('processed');
    if (res.outcome !== 'processed') return;
    expect(res.reminderScheduled).toBe(true);

    // Resend mock invoked once with the rendered template + idempotency key = dedupe.
    const bookingId = [...createdBookingIds].at(-1)!;
    expect(sender.sends).toHaveLength(1);
    expect(sender.sends[0]!.idempotencyKey).toBe(confirmationDedupeKey(bookingId));
    expect(sender.sends[0]!.to).toBe('mother@example.com');
    expect(sender.sends[0]!.html).toContain('Haircut');
    expect(sender.sends[0]!.text).toContain('Nino');

    // NOTIFICATIONS confirmation row is sent.
    const rows = await notifRows(bookingId);
    const conf = rows.find((r) => r.kind === 'booking_confirmation')!;
    expect(conf).toBeTruthy();
    expect(conf.status).toBe('sent');
    expect(conf.sent_at).not.toBeNull();

    // AUDIT_LOG entry, actor = system (null).
    const audit = await auditRows(conf.id as string);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe('notification.booking_confirmation.sent');
    expect(audit[0]!.actor_user_id).toBeNull();

    // SCHEDULED_NOTIFICATIONS reminder at fire_at = start − 2h.
    const sched = await schedRows(bookingId);
    expect(sched).toHaveLength(1);
    expect(sched[0]!.status).toBe('pending');
    const expectedFire = new Date(new Date(startAt).getTime() - 2 * HOUR).getTime();
    expect(new Date(sched[0]!.fire_at as string).getTime()).toBe(expectedFire);
    expect(sched[0]!.dedupe_key).toBe(reminderDedupeKey(bookingId));
  });

  it('ac1_room absent ⇒ confirmation still sent and valid (no room line)', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const sender = new MockSender();
    const svc = svcWith(sender, fixedClock(now));

    const res = await svc.handleBookingCreated(event({ start_at: startAt, room_name: null }));
    expect(res.outcome).toBe('processed');
    expect(sender.sends).toHaveLength(1);
    // no 'Room' label rendered when room is absent.
    expect(sender.sends[0]!.html).not.toContain('Room</td>');
    expect(sender.sends[0]!.text).not.toContain('Room:');
  });
});

describe('ac5_walk-in / start <2h away ⇒ confirmation but NO reminder (AC-5)', () => {
  it('ac5_no SCHEDULED_NOTIFICATIONS row is created when the start is under 2h away', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString(); // 30m out
    const sender = new MockSender();
    const svc = svcWith(sender, fixedClock(now));

    const res = await svc.handleBookingCreated(event({ start_at: startAt, type: 'walk_in' }));
    expect(res.outcome).toBe('processed');
    if (res.outcome !== 'processed') return;
    expect(res.reminderScheduled).toBe(false);

    const bookingId = [...createdBookingIds].at(-1)!;
    expect(sender.sends).toHaveLength(1); // confirmation still sent
    const sched = await schedRows(bookingId);
    expect(sched).toHaveLength(0); // no reminder
  });
});

describe('ac6_edge4_duplicate booking.created is a no-op (AC-6, EDGE-4)', () => {
  it('ac6_second identical event ⇒ exactly one confirmation + one reminder, no second send', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const bookingId = crypto.randomUUID();
    createdBookingIds.add(bookingId);
    const sender = new MockSender();
    const svc = svcWith(sender, fixedClock(now));

    const first = await svc.handleBookingCreated(event({ booking_id: bookingId, start_at: startAt }));
    expect(first.outcome).toBe('processed');

    const second = await svc.handleBookingCreated(event({ booking_id: bookingId, start_at: startAt }));
    expect(second.outcome).toBe('duplicate');

    // exactly one send, one confirmation row, one reminder row.
    expect(sender.sends).toHaveLength(1);
    const rows = await notifRows(bookingId);
    expect(rows.filter((r) => r.kind === 'booking_confirmation')).toHaveLength(1);
    const sched = await schedRows(bookingId);
    expect(sched).toHaveLength(1);
  });
});

describe('no_pii_no token/link leaks into the ledger or audit (§M+2)', () => {
  it('no_pii_persisted rows contain only booking metadata — no token-shaped values', async () => {
    const now = new Date('2026-07-01T09:00:00.000Z');
    const startAt = new Date(now.getTime() + 5 * HOUR).toISOString();
    const sender = new MockSender();
    const svc = svcWith(sender, fixedClock(now));
    const res = await svc.handleBookingCreated(event({ start_at: startAt }));
    if (res.outcome !== 'processed') throw new Error('expected processed');

    const bookingId = [...createdBookingIds].at(-1)!;
    const conf = (await notifRows(bookingId)).find((r) => r.kind === 'booking_confirmation')!;
    const audit = await auditRows(conf.id as string);
    const blob = JSON.stringify(conf) + JSON.stringify(audit);
    expect(blob.toLowerCase()).not.toContain('token');
    expect(blob).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/); // no JWT-shaped value
  });
});
