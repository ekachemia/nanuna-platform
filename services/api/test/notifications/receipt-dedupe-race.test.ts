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
// us_receipt_email [layer=be] — MANDATORY dedupe golden race (tech.md §Test Charter
// / NFR-2 / EDGE-3). REAL parallel transactions, no DB mocks (the EmailSender is
// stubbed per the charter — "don't hit Resend").
//
// The invariant: the SAME billing.visit.settled event processed concurrently must
// yield EXACTLY ONE settlement_receipt row and EXACTLY ONE send; the losers observe
// the ON CONFLICT (dedupe_key) and report `duplicate` (never a second row, never a
// second send). The guarantee is the UNIQUE index notifications_dedupe_key_uidx +
// ON CONFLICT DO NOTHING — not an app-level "have we sent?" check (which would race).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let operator: string;

const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();

/** Thread-safe-enough call counter; each parallel handler shares this stub. */
class CountingEmailSender implements EmailSender {
  public count = 0;
  async send(_req: SendEmailRequest) {
    this.count += 1;
    return { id: `fake-${this.count}` };
  }
}

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `rcptrace_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function seedSettledVisit(totalGel: number): Promise<{ visitId: string; motherId: string }> {
  const motherId = await seedUser('m', 'mother');
  const rows = await sql`
    insert into public.visits
      (mother_id, status, opened_by, total_gel, closed_by, closed_at, payment_method, settled_by, settled_at)
    values
      (${motherId}, 'settled'::visit_status, ${operator}, ${totalGel}, ${operator}, now(), 'desk', ${operator}, now())
    returning id`;
  const visitId = rows[0]!.id as string;
  createdVisitIds.add(visitId);
  await sql`
    insert into public.line_items (visit_id, type, description, quantity, amount_gel, created_by)
    values (${visitId}, 'cafe', 'Coffee', 1, ${totalGel}, ${operator})`;
  return { visitId, motherId };
}

function settledEvent(visitId: string, motherId: string, totalGel: number): BillingVisitSettledEvent {
  return {
    type: 'billing.visit.settled',
    visitId,
    motherId,
    totalGel,
    paymentMethod: 'desk',
    idempotencyKey: `visit:${visitId}:settle`,
  };
}

beforeAll(async () => {
  sql = makeSql(8); // fan out real parallel connections over this file's own pool
  operator = await seedUser('op', 'reception_admin');
}, 60_000);

afterAll(async () => {
  if (createdVisitIds.size) {
    await sql`delete from public.audit_log where entity = 'notifications' and entity_id in (select id from public.notifications where mother_id in (select mother_id from public.visits where id in ${sql([...createdVisitIds])}))`;
    await sql`delete from public.line_items where visit_id in ${sql([...createdVisitIds])}`;
    await sql`delete from public.notifications where mother_id in (select mother_id from public.visits where id in ${sql([...createdVisitIds])})`;
    await sql`delete from public.visits where id in ${sql([...createdVisitIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('edge3_concurrent duplicate processing races one dedupe_key (EDGE-3 / NFR-2)', () => {
  it('edge3_N parallel settled events for one visit ⇒ exactly one row + one send; losers report duplicate', async () => {
    const { visitId, motherId } = await seedSettledVisit(5000);
    const sender = new CountingEmailSender();
    const svc = new ReceiptService(createDbClient(), sender);
    const evt = settledEvent(visitId, motherId, 5000);

    // Fire the SAME settled event many times simultaneously (at-least-once + concurrent).
    const results = await Promise.all(Array.from({ length: 6 }, () => svc.handleVisitSettled(evt)));

    const sent = results.filter((r) => r.outcome === 'sent');
    const duplicates = results.filter((r) => r.outcome === 'duplicate');

    // Exactly one wins; the rest observe the conflict and report duplicate (not a 2nd row/send).
    expect(sent.length).toBe(1);
    expect(duplicates.length).toBe(5);

    // Every result points at the SAME single row.
    const ids = new Set(
      results.flatMap((r) => (r.outcome === 'skipped' ? [] : [r.notificationId])),
    );
    expect(ids.size).toBe(1);

    // Ground truth: exactly one row, one sent status, and exactly ONE send.
    const rows = await sql`select id, status from public.notifications where dedupe_key = ${receiptDedupeKeyFor(visitId)}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.status).toBe('sent');
    expect(sender.count).toBe(1);

    const audit = await sql`
      select count(*)::int as n from public.audit_log
      where entity = 'notifications' and entity_id = ${rows[0]!.id}
      and action = 'notification.settlement_receipt.sent'`;
    expect(audit[0]!.n).toBe(1);
  }, 60_000);
});
