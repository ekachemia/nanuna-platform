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
// us_email_verification [layer=be] — the auth-email RECORDER, against the LIVE
// dev DB. Supabase sends the verification email; this module records it from the
// signed Supabase Auth webhook (tech.md D-1/D-5). We seed a REAL auth.users row
// (handle_new_user mints public.users so notifications.mother_id FK holds), then
// drive NotificationsService.recordAuthEmail with a validated payload.
//
// Coverage:
//   - AC-1/AC-2: signup webhook ⇒ one NOTIFICATIONS row (kind=email_verification,
//     status=sent, sent_at=<webhook sent_at>) + notification.email_verification.sent
//     AUDIT_LOG entry containing NO token value (§M+2).
//   - AC-4/EDGE-3: redelivered webhook (same user_id+sent_at) ⇒ no duplicate row.
//   - AC-5: resend (new sent_at) ⇒ a NEW historical row; distinct sends not collapsed.
//   - invariant: to_email stored normalized.
//   - AC-3/EDGE-1: a recorder write error sweeps the row queued → failed.
//   - ignored: a non-signup email_action_type records nothing.
// Every seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: NotificationsService;
let mother: string;

const createdUserIds = new Set<string>();
const createdNotifIds = new Set<string>();

const iso = (offsetMs = 0): string => new Date(Date.now() + offsetMs).toISOString();

function payload(over: Partial<AuthEmailWebhookPayload> = {}): AuthEmailWebhookPayload {
  return {
    user_id: over.user_id ?? mother,
    email: over.email ?? 'mother@example.com',
    email_action_type: over.email_action_type ?? 'signup',
    sent_at: over.sent_at ?? iso(),
  };
}

async function trackRow(id: string): Promise<void> {
  createdNotifIds.add(id);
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
  const db = createDbClient();
  svc = new NotificationsService(db);
  const email = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  mother = await seedAuthUser(sql, email);
  createdUserIds.add(mother);
}, 60_000);

afterAll(async () => {
  if (createdNotifIds.size) {
    await sql`delete from public.audit_log where entity = 'notifications' and entity_id in ${sql([...createdNotifIds])}`;
    await sql`delete from public.notifications where id in ${sql([...createdNotifIds])}`;
  }
  // Sweep any leftover rows for the seeded users (defensive).
  await sql`delete from public.audit_log where entity = 'notifications' and entity_id in (select id from public.notifications where mother_id in ${sql([...createdUserIds])})`;
  await sql`delete from public.notifications where mother_id in ${sql([...createdUserIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('ac1_ac2_signed signup webhook records a sent row + audit (AC-1, AC-2)', () => {
  it('ac1_ac2_creates one NOTIFICATIONS row status=sent with sent_at, and a redacted audit entry', async () => {
    const sentAt = iso();
    const res = await svc.recordAuthEmail(payload({ sent_at: sentAt }));
    expect(res.outcome).toBe('recorded');
    if (res.outcome !== 'recorded') return;
    await trackRow(res.record.id);

    expect(res.record.kind).toBe('email_verification');
    expect(res.record.motherId).toBe(mother);
    expect(res.record.toEmail).toBe('mother@example.com');
    expect(res.record.status).toBe('sent');
    expect(res.record.sentAt).toBe(new Date(sentAt).toISOString());
    expect(res.record.dedupeKey).toBe(dedupeKeyFor(mother, sentAt));

    // Ground truth in the DB.
    const rows = await sql`select status, sent_at, kind, to_email, dedupe_key from public.notifications where id = ${res.record.id}`;
    expect(rows[0]!.status).toBe('sent');
    expect(rows[0]!.kind).toBe('email_verification');
    expect(rows[0]!.sent_at).not.toBeNull();

    // §M+2 audit — notification.email_verification.sent, entity/recipient recorded.
    const audit = await auditFor(res.record.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('notification.email_verification.sent');
    expect(audit[0]!.entity).toBe('notifications');
    expect(audit[0]!.entity_id).toBe(res.record.id);
    // actor = system (null; no fake system user — audit-log skill).
    expect(audit[0]!.actor_user_id).toBeNull();
  });

  it('ac2_the audit entry (and the ledger row) contain NO token/link value (§M+2, D-1)', async () => {
    const res = await svc.recordAuthEmail(payload({ sent_at: iso() }));
    if (res.outcome !== 'recorded') throw new Error('expected recorded');
    await trackRow(res.record.id);

    const audit = await auditFor(res.record.id);
    const blob = JSON.stringify(audit) + JSON.stringify(res.record);
    // No token-ish material anywhere in what we persisted/returned.
    expect(blob.toLowerCase()).not.toContain('token');
    expect(blob).not.toContain('verify?');
    expect(blob).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/); // no JWT-shaped value
  });
});

describe('invariant_to_email is stored normalized (trim + lowercase)', () => {
  it('normalizes a mixed-case/whitespace recipient (via the validated payload)', async () => {
    // The payload arriving here is already Zod-normalized (the controller validates
    // AFTER signature verify); assert the normalized value round-trips to the row.
    const { AuthEmailWebhookPayload } = await import(
      '../../src/modules/notifications/dto/notification.dto.js'
    );
    const parsed = AuthEmailWebhookPayload.parse({
      user_id: mother,
      email: '  MixedCase@Example.COM  ',
      email_action_type: 'signup',
      sent_at: iso(),
    });
    const res = await svc.recordAuthEmail(parsed);
    if (res.outcome !== 'recorded') throw new Error('expected recorded');
    await trackRow(res.record.id);
    expect(res.record.toEmail).toBe('mixedcase@example.com');
  });
});

describe('ac4_edge3_redelivered webhook does not duplicate (AC-4, EDGE-3)', () => {
  it('ac4_the same user_id + sent_at delivered twice ⇒ exactly one row; second is a no-op', async () => {
    const sentAt = iso();
    const p = payload({ sent_at: sentAt });

    const first = await svc.recordAuthEmail(p);
    if (first.outcome !== 'recorded') throw new Error('expected first recorded');
    await trackRow(first.record.id);

    const second = await svc.recordAuthEmail(p);
    expect(second.outcome).toBe('duplicate');
    if (second.outcome === 'duplicate') {
      expect(second.record.id).toBe(first.record.id); // same row, not a new one
    }

    // exactly one row + exactly one audit entry for that dedupe_key.
    const rows = await sql`select id from public.notifications where dedupe_key = ${dedupeKeyFor(mother, sentAt)}`;
    expect(rows.length).toBe(1);
    const audit = await auditFor(first.record.id);
    expect(audit.length).toBe(1);
  });
});

describe('ac5_resend produces a fresh historical row (AC-5)', () => {
  it('ac5_a new sent_at (genuine resend) creates a NEW row; the prior row is untouched', async () => {
    const firstSentAt = iso();
    const resendSentAt = iso(1000); // a later, distinct send

    const first = await svc.recordAuthEmail(payload({ sent_at: firstSentAt }));
    if (first.outcome !== 'recorded') throw new Error('expected first recorded');
    await trackRow(first.record.id);

    const resend = await svc.recordAuthEmail(payload({ sent_at: resendSentAt }));
    expect(resend.outcome).toBe('recorded');
    if (resend.outcome !== 'recorded') return;
    await trackRow(resend.record.id);

    expect(resend.record.id).not.toBe(first.record.id); // a NEW historical row
    expect(resend.record.dedupeKey).not.toBe(first.record.dedupeKey);

    // Both rows exist; the prior row is preserved as history.
    const rows = await sql`
      select id from public.notifications where mother_id = ${mother}
      and dedupe_key in (${dedupeKeyFor(mother, firstSentAt)}, ${dedupeKeyFor(mother, resendSentAt)})`;
    expect(rows.length).toBe(2);
  });

  it('ac5_distinct sends are NOT collapsed — proves the key is not user_id-only', async () => {
    const a = await svc.recordAuthEmail(payload({ sent_at: iso(2000) }));
    const b = await svc.recordAuthEmail(payload({ sent_at: iso(3000) }));
    if (a.outcome !== 'recorded' || b.outcome !== 'recorded') throw new Error('expected both recorded');
    await trackRow(a.record.id);
    await trackRow(b.record.id);
    expect(a.record.id).not.toBe(b.record.id);
  });
});

describe('ac3_edge1_recorder write error sweeps the row to failed (AC-3, EDGE-1)', () => {
  it('ac3_a failing post-insert step drives status=failed (never dangling) via the service path, no identity mutation', async () => {
    // Drive the REAL service failure path: after the successful queued insert, make
    // the mark-sent transaction throw so the catch block runs its queued → failed
    // sweep. We wrap the live Drizzle client so `.transaction(...)` throws once,
    // while `.insert(...)` (the initial queued insert) and the subsequent sweep
    // `.update(...)` still hit the live DB — proving the row is not left dangling.
    const db = createDbClient();
    let failedOnce = false;
    const wrapped = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'transaction' && !failedOnce) {
          return async () => {
            failedOnce = true;
            throw new Error('simulated recorder write error');
          };
        }
        const value = Reflect.get(target, prop, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as typeof db;

    const failingSvc = new NotificationsService(wrapped);
    const sentAt = iso(4000);

    await expect(failingSvc.recordAuthEmail(payload({ sent_at: sentAt }))).rejects.toThrow(
      /simulated recorder write error/,
    );

    // The queued row was inserted then swept to failed with a reason — not dangling.
    const dedupe = dedupeKeyFor(mother, sentAt);
    const rows = await sql`select id, status, failure_reason, sent_at from public.notifications where dedupe_key = ${dedupe}`;
    expect(rows.length).toBe(1);
    createdNotifIds.add(rows[0]!.id as string);
    expect(rows[0]!.status).toBe('failed');
    expect(rows[0]!.failure_reason).toContain('simulated recorder write error');
    expect(rows[0]!.sent_at).toBeNull(); // never marked sent

    // No `sent` audit was written (the mark-sent transaction rolled back).
    const audit = await auditFor(rows[0]!.id as string);
    expect(audit.length).toBe(0);

    // Account/identity state is never touched by this module (OOS-2).
    const user = await sql`select role from public.users where id = ${mother}`;
    expect(user[0]!.role).toBe('mother');
  });
});

describe('ignored_non-signup action records nothing (v1 scope)', () => {
  it('a recovery/email_change/invite webhook is ignored — no row', async () => {
    for (const action of ['recovery', 'email_change', 'invite'] as const) {
      const res = await svc.recordAuthEmail(payload({ email_action_type: action, sent_at: iso() }));
      expect(res.outcome).toBe('ignored');
    }
    // no rows for the recovery/etc dedupe (there is no such dedupe — nothing written).
    const rows = await sql`
      select count(*)::int as n from public.notifications
      where mother_id = ${mother} and kind <> 'email_verification'`;
    expect(rows[0]!.n).toBe(0);
  });
});
