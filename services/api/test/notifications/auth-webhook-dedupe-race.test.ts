import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { NotificationsService } from '../../src/modules/notifications/notifications.service.js';
import {
  type AuthEmailWebhookPayload,
  dedupeKeyFor,
} from '../../src/modules/notifications/dto/notification.dto.js';

// ---------------------------------------------------------------------------
// us_email_verification [layer=be] — MANDATORY dedupe golden race (tech.md
// §Test Charter / NFR-2 / EDGE-3). REAL parallel transactions, no mocks.
//
// The invariant: the SAME Supabase send (same dedupe_key) processed concurrently
// must yield EXACTLY ONE notifications row and EXACTLY ONE `sent` audit entry; the
// loser observes the ON CONFLICT and reports `duplicate` (never a 500, never a
// second row). The guarantee is the UNIQUE index on dedupe_key + ON CONFLICT DO
// NOTHING — not an app-level "have we sent?" check (which would race).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: NotificationsService;
let mother: string;

const createdUserIds = new Set<string>();
const createdNotifIds = new Set<string>();

const iso = (offsetMs = 0): string => new Date(Date.now() + offsetMs).toISOString();

function payload(sentAt: string): AuthEmailWebhookPayload {
  return { user_id: mother, email: 'mother@example.com', email_action_type: 'signup', sent_at: sentAt };
}

beforeAll(async () => {
  sql = makeSql(4); // fan out real parallel connections over this file's own pool
  const db = createDbClient();
  svc = new NotificationsService(db);
  const email = `notif_race_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  mother = await seedAuthUser(sql, email);
  createdUserIds.add(mother);
}, 60_000);

afterAll(async () => {
  await sql`delete from public.audit_log where entity = 'notifications' and entity_id in (select id from public.notifications where mother_id in ${sql([...createdUserIds])})`;
  await sql`delete from public.notifications where mother_id in ${sql([...createdUserIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  void createdNotifIds;
  await sql.end();
}, 60_000);

describe('edge3_concurrent duplicate processing races one dedupe_key (EDGE-3 / NFR-2)', () => {
  it('edge3_N parallel webhooks for the same send ⇒ exactly one row + one sent audit; losers report duplicate', async () => {
    const sentAt = iso();
    const p = payload(sentAt);

    // Fire the SAME webhook many times simultaneously (at-least-once + concurrent).
    const results = await Promise.all(Array.from({ length: 6 }, () => svc.recordAuthEmail(p)));

    const recorded = results.filter((r) => r.outcome === 'recorded');
    const duplicates = results.filter((r) => r.outcome === 'duplicate');

    // Exactly one wins; the rest observe the conflict and report duplicate (not 500).
    expect(recorded.length).toBe(1);
    expect(duplicates.length).toBe(5);

    // Every result points at the SAME single row.
    const ids = new Set(
      results.flatMap((r) => (r.outcome === 'ignored' ? [] : [r.record.id])),
    );
    expect(ids.size).toBe(1);

    // Ground truth: exactly one row and exactly one `sent` audit for this dedupe_key.
    const rows = await sql`select id, status from public.notifications where dedupe_key = ${dedupeKeyFor(mother, sentAt)}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.status).toBe('sent');

    const audit = await sql`
      select count(*)::int as n from public.audit_log
      where entity = 'notifications' and entity_id = ${rows[0]!.id}
      and action = 'notification.email_verification.sent'`;
    expect(audit[0]!.n).toBe(1);
  }, 60_000);

  it('edge3_repeated races keep the invariant (distinct sends still get distinct rows)', async () => {
    for (let i = 0; i < 3; i++) {
      const sentAt = iso(10_000 + i * 1000);
      const p = payload(sentAt);
      const results = await Promise.all(Array.from({ length: 4 }, () => svc.recordAuthEmail(p)));
      expect(results.filter((r) => r.outcome === 'recorded').length).toBe(1);
      const rows = await sql`select id from public.notifications where dedupe_key = ${dedupeKeyFor(mother, sentAt)}`;
      expect(rows.length).toBe(1);
    }
  }, 120_000);
});
