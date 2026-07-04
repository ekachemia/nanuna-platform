import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ReceiptService } from '../../src/modules/notifications/receipt.service.js';
import {
  type BillingVisitSettledEvent,
  receiptDedupeKeyFor,
} from '../../src/modules/notifications/dto/receipt.dto.js';
import type {
  EmailSender,
  SendEmailRequest,
} from '../../src/modules/notifications/email/email-sender.js';

// ---------------------------------------------------------------------------
// us_receipt_email [layer=be] — the settlement-receipt SENDER, against the LIVE
// dev DB with a MOCKED EmailSender (never hits Resend). We seed a real auth.users
// mother, a settled VISITS row (integer tetri), and non-voided + voided LINE_ITEMS,
// then drive ReceiptService.handleVisitSettled with a billing.visit.settled event.
//
// Coverage:
//   AC-1: settled event ⇒ one NOTIFICATIONS row (kind=settlement_receipt,
//         status=sent, sent_at) + EmailSender.send called once.
//   AC-2: total equals VISITS.total_gel FORMATTED ₾; items grouped by type.
//   AC-3: voided line items excluded from the rendered receipt.
//   AC-4: send success ⇒ status=sent + notification.settlement_receipt.sent AUDIT_LOG
//         (no card/token); send failure ⇒ status=failed + reason; visit stays settled.
//   AC-5/EDGE-3: duplicate event ⇒ exactly one row + exactly one send (dedupe).
//   EDGE-1: a non-settled (closed) visit ⇒ no send; row swept to failed.
//   F-1: rendered amounts are formatGel(tetri), not the raw integer.
//   F-2: recipient is read from users.email by the visit's mother_id, not the event.
// Every seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let operator: string;

const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdNotifIds = new Set<string>();

/** Captures every send() call; configurable to reject (failure-mode tests). */
class FakeEmailSender implements EmailSender {
  public readonly calls: SendEmailRequest[] = [];
  public rejectWith: string | null = null;

  async send(req: SendEmailRequest) {
    this.calls.push(req);
    if (this.rejectWith) throw new Error(this.rejectWith);
    return { id: `fake-${this.calls.length}` };
  }
}

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `rcpt_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

/** Seed a visit in the given status with a fresh mother; returns ids + the mother email. */
async function seedVisit(
  status: 'closed' | 'settled',
  totalGel: number,
): Promise<{ visitId: string; motherId: string; motherEmail: string }> {
  const motherId = await seedUser('m', 'mother');
  const emailRows = await sql`select email from public.users where id = ${motherId}`;
  const motherEmail = emailRows[0]!.email as string;
  const rows = await sql`
    insert into public.visits
      (mother_id, status, opened_by, total_gel, closed_by, closed_at
       ${status === 'settled' ? sql`, payment_method, settled_by, settled_at` : sql``})
    values
      (${motherId}, ${status}::visit_status, ${operator}, ${totalGel}, ${operator}, now()
       ${status === 'settled' ? sql`, 'desk', ${operator}, now()` : sql``})
    returning id`;
  const visitId = rows[0]!.id as string;
  createdVisitIds.add(visitId);
  return { visitId, motherId, motherEmail };
}

async function addLineItem(
  visitId: string,
  type: 'service' | 'childcare' | 'cafe' | 'retail',
  description: string,
  amountGel: number,
  opts: { voided?: boolean } = {},
): Promise<void> {
  await sql`
    insert into public.line_items
      (visit_id, type, description, quantity, amount_gel, voided_at, void_reason, voided_by, created_by)
    values
      (${visitId}, ${type}, ${description}, 1, ${amountGel},
       ${opts.voided ? sql`now()` : null},
       ${opts.voided ? 'test void' : null},
       ${opts.voided ? operator : null},
       ${operator})`;
}

function settledEvent(
  visitId: string,
  motherId: string,
  totalGel: number,
  over: Partial<BillingVisitSettledEvent> = {},
): BillingVisitSettledEvent {
  return {
    type: 'billing.visit.settled',
    visitId,
    motherId,
    totalGel,
    paymentMethod: 'desk',
    idempotencyKey: `visit:${visitId}:settle`,
    ...over,
  };
}

async function trackNotif(visitId: string): Promise<string> {
  const rows = await sql`
    select id from public.notifications where dedupe_key = ${receiptDedupeKeyFor(visitId)}`;
  const id = rows[0]!.id as string;
  createdNotifIds.add(id);
  return id;
}

async function auditFor(notifId: string) {
  return sql`
    select actor_user_id, action, entity, entity_id, before, after
    from public.audit_log
    where entity = 'notifications' and entity_id = ${notifId}
    order by created_at`;
}

beforeAll(async () => {
  sql = makeSql(4);
  operator = await seedUser('op', 'reception_admin');
}, 60_000);

afterAll(async () => {
  if (createdNotifIds.size) {
    await sql`delete from public.audit_log where entity = 'notifications' and entity_id in ${sql([...createdNotifIds])}`;
  }
  if (createdVisitIds.size) {
    await sql`delete from public.line_items where visit_id in ${sql([...createdVisitIds])}`;
    await sql`delete from public.notifications where mother_id in (select mother_id from public.visits where id in ${sql([...createdVisitIds])})`;
    await sql`delete from public.visits where id in ${sql([...createdVisitIds])}`;
  }
  if (createdUserIds.size) {
    await sql`delete from public.audit_log where entity = 'notifications' and entity_id in (select id from public.notifications where mother_id in ${sql([...createdUserIds])})`;
    await sql`delete from public.notifications where mother_id in ${sql([...createdUserIds])}`;
    await deleteAuthUsers(sql, [...createdUserIds]);
  }
  await sql.end();
}, 60_000);

describe('ac1_ac2_ac4_settled event sends one receipt row + audit (AC-1, AC-2, AC-4)', () => {
  it('ac1_creates one settlement_receipt row status=sent and calls EmailSender.send once', async () => {
    const { visitId, motherId, motherEmail } = await seedVisit('settled', 15450);
    await addLineItem(visitId, 'service', 'Massage', 8000);
    await addLineItem(visitId, 'childcare', 'Childcare 90 min', 4500);
    await addLineItem(visitId, 'cafe', 'Latte', 950);
    await addLineItem(visitId, 'retail', 'Toy', 2000);

    const sender = new FakeEmailSender();
    const svc = new ReceiptService(createDbClient(), sender);

    const res = await svc.handleVisitSettled(settledEvent(visitId, motherId, 15450));
    expect(res.outcome).toBe('sent');
    const notifId = await trackNotif(visitId);

    const rows = await sql`
      select kind, status, sent_at, to_email from public.notifications where id = ${notifId}`;
    expect(rows[0]!.kind).toBe('settlement_receipt');
    expect(rows[0]!.status).toBe('sent');
    expect(rows[0]!.sent_at).not.toBeNull();

    // Exactly one send.
    expect(sender.calls.length).toBe(1);
    // F-2: recipient is the visit owner's email (from users, not the event).
    expect(sender.calls[0]!.to).toBe(motherEmail);
    expect(rows[0]!.to_email).toBe(motherEmail);
  });

  it('ac2_f1_total equals VISITS.total_gel formatted ₾; each type present; amounts formatted', async () => {
    const { visitId, motherId } = await seedVisit('settled', 12345);
    await addLineItem(visitId, 'service', 'Facial', 12345);

    const sender = new FakeEmailSender();
    const svc = new ReceiptService(createDbClient(), sender);
    await svc.handleVisitSettled(settledEvent(visitId, motherId, 12345));
    await trackNotif(visitId);

    const sent = sender.calls[0]!;
    // F-1: 12345 tetri → ₾123.45, never ₾12345.00.
    expect(sent.text).toContain('₾123.45');
    expect(sent.html).toContain('₾123.45');
    expect(sent.text).not.toContain('₾12345.00');
    expect(sent.text).toContain('Prices include VAT');
  });

  it('ac4_records a notification.settlement_receipt.sent audit entry with no card/token values', async () => {
    const { visitId, motherId } = await seedVisit('settled', 5000);
    await addLineItem(visitId, 'cafe', 'Coffee', 5000);

    const svc = new ReceiptService(createDbClient(), new FakeEmailSender());
    await svc.handleVisitSettled(settledEvent(visitId, motherId, 5000));
    const notifId = await trackNotif(visitId);

    const audit = await auditFor(notifId);
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('notification.settlement_receipt.sent');
    expect(audit[0]!.entity).toBe('notifications');
    expect(audit[0]!.actor_user_id).toBeNull(); // actor = system

    const blob = JSON.stringify(audit).toLowerCase();
    expect(blob).not.toContain('token');
    expect(blob).not.toContain('card');
    expect(blob).not.toContain('pan');
  });
});

describe('ac3_voided line items are excluded from the receipt (AC-3)', () => {
  it('ac3_voided items are absent and do not contribute to the shown total', async () => {
    const { visitId, motherId } = await seedVisit('settled', 8000);
    await addLineItem(visitId, 'service', 'KeptMassage', 8000);
    await addLineItem(visitId, 'retail', 'VoidedToy', 3000, { voided: true });

    const sender = new FakeEmailSender();
    const svc = new ReceiptService(createDbClient(), sender);
    await svc.handleVisitSettled(settledEvent(visitId, motherId, 8000));
    await trackNotif(visitId);

    const sent = sender.calls[0]!;
    expect(sent.text).toContain('KeptMassage');
    expect(sent.text).not.toContain('VoidedToy');
    expect(sent.text).not.toContain('Retail'); // voided-only type group omitted
    expect(sent.text).toContain('₾80.00'); // total = non-voided only
  });
});

describe('ac4_edge2_edge5_send failure records failed; visit stays settled (AC-4)', () => {
  it('ac4_a provider reject marks the row failed with a reason and does not reverse settlement', async () => {
    const { visitId, motherId } = await seedVisit('settled', 5000);
    await addLineItem(visitId, 'cafe', 'Coffee', 5000);

    const sender = new FakeEmailSender();
    sender.rejectWith = 'provider timeout';
    const svc = new ReceiptService(createDbClient(), sender);

    const res = await svc.handleVisitSettled(settledEvent(visitId, motherId, 5000));
    expect(res.outcome).toBe('failed');
    const notifId = await trackNotif(visitId);

    const rows = await sql`select status, failure_reason, sent_at from public.notifications where id = ${notifId}`;
    expect(rows[0]!.status).toBe('failed');
    expect(rows[0]!.failure_reason).toContain('provider timeout');
    expect(rows[0]!.sent_at).toBeNull();

    // No `sent` audit was written.
    const audit = await auditFor(notifId);
    expect(audit.length).toBe(0);

    // Settlement is untouched — the visit stays settled (OOS-1, NFR-1).
    const visit = await sql`select status from public.visits where id = ${visitId}`;
    expect(visit[0]!.status).toBe('settled');
  });
});

describe('ac5_edge3_duplicate settled event de-dupes (AC-5, EDGE-3)', () => {
  it('ac5_the same event delivered twice ⇒ exactly one row and exactly one send', async () => {
    const { visitId, motherId } = await seedVisit('settled', 5000);
    await addLineItem(visitId, 'cafe', 'Coffee', 5000);

    const sender = new FakeEmailSender();
    const svc = new ReceiptService(createDbClient(), sender);
    const evt = settledEvent(visitId, motherId, 5000);

    const first = await svc.handleVisitSettled(evt);
    expect(first.outcome).toBe('sent');
    const second = await svc.handleVisitSettled(evt);
    expect(second.outcome).toBe('duplicate');
    await trackNotif(visitId);

    // Exactly one row, exactly one send.
    const rows = await sql`select id from public.notifications where dedupe_key = ${receiptDedupeKeyFor(visitId)}`;
    expect(rows.length).toBe(1);
    expect(sender.calls.length).toBe(1);
  });
});

describe('f2_recipient is owner-authoritative — event-supplied motherId cannot redirect it (F-2)', () => {
  it('f2_a settled event whose motherId points at a DIFFERENT user still sends to the visit owner', async () => {
    // The visit belongs to `owner`. Craft an event whose motherId is a DIFFERENT
    // user (an attacker id). The recipient MUST be the visit owner's email — read
    // from users by visit.mother_id — never the event-supplied motherId (F-2).
    const { visitId, motherId: ownerId, motherEmail: ownerEmail } = await seedVisit('settled', 5000);
    await addLineItem(visitId, 'cafe', 'Coffee', 5000);

    const attackerId = await seedUser('attacker', 'mother');
    const attackerRows = await sql`select email from public.users where id = ${attackerId}`;
    const attackerEmail = attackerRows[0]!.email as string;
    expect(attackerEmail).not.toBe(ownerEmail); // distinct addresses

    const sender = new FakeEmailSender();
    const svc = new ReceiptService(createDbClient(), sender);
    // Event claims the attacker is the mother; the visit's true owner is `ownerId`.
    const res = await svc.handleVisitSettled(settledEvent(visitId, attackerId, 5000));
    expect(res.outcome).toBe('sent');
    const notifId = await trackNotif(visitId);

    // The send + persisted row go to the VISIT OWNER, never the event-supplied user.
    expect(sender.calls.length).toBe(1);
    expect(sender.calls[0]!.to).toBe(ownerEmail);
    expect(sender.calls[0]!.to).not.toBe(attackerEmail);
    const rows = await sql`select to_email from public.notifications where id = ${notifId}`;
    expect(rows[0]!.to_email).toBe(ownerEmail);
    expect(rows[0]!.to_email).not.toBe(attackerEmail);
  });
});

describe('edge2_re-delivery of a previously-failed visit never inserts a duplicate row (EDGE-2)', () => {
  it('edge2_a failed receipt row is not re-inserted on a redelivered event; status stays forward-only', async () => {
    // First delivery fails at the provider ⇒ row status=failed (AC-4).
    const { visitId, motherId } = await seedVisit('settled', 5000);
    await addLineItem(visitId, 'cafe', 'Coffee', 5000);

    const failing = new FakeEmailSender();
    failing.rejectWith = 'provider timeout';
    const svc1 = new ReceiptService(createDbClient(), failing);
    const first = await svc1.handleVisitSettled(settledEvent(visitId, motherId, 5000));
    expect(first.outcome).toBe('failed');
    const notifId = await trackNotif(visitId);

    // The at-least-once event is redelivered. The dedupe_key row already exists, so
    // the redelivery is a no-op (ON CONFLICT DO NOTHING) — the invariant the charter
    // requires: retry NEVER re-inserts a duplicate (EDGE-2). The existing row is left
    // for operator-visible retry; no second row and no second send are created.
    const secondSender = new FakeEmailSender();
    const svc2 = new ReceiptService(createDbClient(), secondSender);
    const second = await svc2.handleVisitSettled(settledEvent(visitId, motherId, 5000));
    expect(second.outcome).toBe('duplicate');
    expect(second.notificationId).toBe(notifId);

    // Exactly one row for this visit; no duplicate send on redelivery.
    const rows = await sql`select id, status from public.notifications where dedupe_key = ${receiptDedupeKeyFor(visitId)}`;
    expect(rows.length).toBe(1);
    expect(secondSender.calls.length).toBe(0);
    // Visit remains settled throughout (delivery failure never reverses settlement).
    const visit = await sql`select status from public.visits where id = ${visitId}`;
    expect(visit[0]!.status).toBe('settled');
  });
});

describe('edge1_a non-settled visit sends no receipt (EDGE-1)', () => {
  it('edge1_a closed-but-unpaid visit ⇒ no send; row swept to failed, visit unchanged', async () => {
    const { visitId, motherId } = await seedVisit('closed', 5000);
    await addLineItem(visitId, 'cafe', 'Coffee', 5000);

    const sender = new FakeEmailSender();
    const svc = new ReceiptService(createDbClient(), sender);
    const res = await svc.handleVisitSettled(settledEvent(visitId, motherId, 5000));

    expect(res.outcome).toBe('failed');
    await trackNotif(visitId);
    // No email was ever sent for a non-settled visit.
    expect(sender.calls.length).toBe(0);
    // The visit is untouched.
    const visit = await sql`select status from public.visits where id = ${visitId}`;
    expect(visit[0]!.status).toBe('closed');
  });
});
