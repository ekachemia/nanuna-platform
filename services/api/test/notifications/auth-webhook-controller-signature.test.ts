import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { NotificationsController } from '../../src/modules/notifications/notifications.controller.js';
import { NotificationsService } from '../../src/modules/notifications/notifications.service.js';
import {
  WEBHOOK_ID_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  signHexBody,
  signStandardWebhook,
} from '../../src/modules/notifications/webhook-signature.js';
import { dedupeKeyFor } from '../../src/modules/notifications/dto/notification.dto.js';

// ---------------------------------------------------------------------------
// us_email_verification [layer=be] — CONTROLLER-level signature gate against the
// LIVE dev DB. This is the Test Charter security control:
//
//   "a payload with a missing/invalid Supabase signature is rejected (401/403)
//    and writes NOTHING (forgery/replay control)."
//
// The pure verifyWebhookSignature() function is unit-tested in webhook-dto.test.ts.
// This file proves the CONTROLLER wires it correctly: it verifies over the RAW body
// BEFORE any write, throws ForbiddenException (403) on a bad/missing signature, and
// crucially leaves ZERO notifications rows for that payload. It also proves the
// happy path: a VALID signature ⇒ the recorder runs and one row is written — so the
// rejection assertions are not vacuously true (the payload WOULD have written a row).
//
// We instantiate the controller directly (repo idiom — no supertest), building the
// { rawBody } request Nest populates when created with { rawBody: true } (main.ts).
// The signature is computed over the EXACT bytes in req.rawBody, matching production.
// Every seeded row/user is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let controller: NotificationsController;
let mother: string;

const createdUserIds = new Set<string>();
const createdNotifIds = new Set<string>();

const SECRET = 'whsec_controller_test_secret_us_email_verification';
const iso = (offsetMs = 0): string => new Date(Date.now() + offsetMs).toISOString();

interface RawReq {
  rawBody?: Buffer;
}

function bodyFor(sentAt: string): { raw: string; dedupe: string } {
  const raw = JSON.stringify({
    user_id: mother,
    email: 'Mother@Example.COM',
    email_action_type: 'signup',
    sent_at: sentAt,
  });
  return { raw, dedupe: dedupeKeyFor(mother, sentAt) };
}

async function countByDedupe(dedupe: string): Promise<number> {
  const rows = await sql`select id from public.notifications where dedupe_key = ${dedupe}`;
  for (const r of rows) createdNotifIds.add(r.id as string);
  return rows.length;
}

beforeAll(async () => {
  sql = makeSql(4);
  const db = createDbClient();
  controller = new NotificationsController(new NotificationsService(db));
  mother = await seedAuthUser(
    sql,
    `notif_ctrl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`,
  );
  createdUserIds.add(mother);
}, 60_000);

beforeEach(() => {
  process.env.SUPABASE_AUTH_WEBHOOK_SECRET = SECRET;
});

afterAll(async () => {
  if (createdNotifIds.size) {
    await sql`delete from public.audit_log where entity = 'notifications' and entity_id in ${sql([...createdNotifIds])}`;
    await sql`delete from public.notifications where id in ${sql([...createdNotifIds])}`;
  }
  await sql`delete from public.audit_log where entity = 'notifications' and entity_id in (select id from public.notifications where mother_id in ${sql([...createdUserIds])})`;
  await sql`delete from public.notifications where mother_id in ${sql([...createdUserIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('security_controller rejects bad/missing signature BEFORE any write (Test Charter)', () => {
  it('security_a payload with NO signature header ⇒ 403 ForbiddenException and ZERO rows', async () => {
    const { raw, dedupe } = bodyFor(iso());
    const req: RawReq = { rawBody: Buffer.from(raw, 'utf8') };

    await expect(
      controller.authWebhook(req, undefined, undefined, undefined),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Nothing was written — the signature is checked before the recorder runs.
    expect(await countByDedupe(dedupe)).toBe(0);
  });

  it('security_a payload with an INVALID (wrong-secret) signature ⇒ 403 and ZERO rows', async () => {
    const sentAt = iso(1000);
    const { raw, dedupe } = bodyFor(sentAt);
    const req: RawReq = { rawBody: Buffer.from(raw, 'utf8') };
    // Signed with a DIFFERENT secret ⇒ must not verify against SECRET.
    const forged = signHexBody('whsec_attacker', raw);

    await expect(
      controller.authWebhook(req, undefined, undefined, forged),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(await countByDedupe(dedupe)).toBe(0);
  });

  it('security_a TAMPERED body (valid sig over different bytes) ⇒ 403 and ZERO rows', async () => {
    const sentAt = iso(2000);
    const { raw, dedupe } = bodyFor(sentAt);
    // Attacker signs a benign body, then swaps in a hostile recipient in the actual
    // rawBody. The signature no longer matches the bytes the controller verifies.
    const sig = signHexBody(SECRET, raw);
    const tampered = raw.replace('Mother@Example.COM', 'attacker@evil.com');
    const req: RawReq = { rawBody: Buffer.from(tampered, 'utf8') };

    await expect(
      controller.authWebhook(req, undefined, undefined, sig),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(await countByDedupe(dedupe)).toBe(0);
  });

  it('security_a missing rawBody (cannot verify over exact bytes) ⇒ 403 and ZERO rows', async () => {
    const { raw, dedupe } = bodyFor(iso(3000));
    // Even a syntactically valid hex signature cannot save a request whose bytes we
    // cannot see — default-deny.
    const sig = signHexBody(SECRET, raw);
    const req: RawReq = {}; // rawBody absent

    await expect(
      controller.authWebhook(req, undefined, undefined, sig),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(await countByDedupe(dedupe)).toBe(0);
  });

  it('security_no secret configured ⇒ default-deny 403 even with a "valid" sig, ZERO rows', async () => {
    const { raw, dedupe } = bodyFor(iso(4000));
    const sig = signHexBody(SECRET, raw);
    const req: RawReq = { rawBody: Buffer.from(raw, 'utf8') };
    delete process.env.SUPABASE_AUTH_WEBHOOK_SECRET;

    await expect(
      controller.authWebhook(req, undefined, undefined, sig),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(await countByDedupe(dedupe)).toBe(0);
  });
});

describe('security_controller ACCEPTS a valid signature and records (rejections are not vacuous)', () => {
  it('security_valid hex-HMAC signature ⇒ recorder runs, exactly one row written', async () => {
    const sentAt = iso(5000);
    const { raw, dedupe } = bodyFor(sentAt);
    const req: RawReq = { rawBody: Buffer.from(raw, 'utf8') };
    const sig = signHexBody(SECRET, raw);

    const res = await controller.authWebhook(req, undefined, undefined, sig);
    expect(res.outcome).toBe('recorded');
    if (res.outcome === 'recorded') createdNotifIds.add(res.record.id);

    // Proves the SAME payload the rejection tests used WOULD write a row — so the
    // "ZERO rows" assertions above genuinely credit the signature gate.
    expect(await countByDedupe(dedupe)).toBe(1);
  });

  it('security_valid Standard-Webhooks signature (v1,<base64>) ⇒ recorder runs, one row', async () => {
    const sentAt = iso(6000);
    const { raw, dedupe } = bodyFor(sentAt);
    const req: RawReq = { rawBody: Buffer.from(raw, 'utf8') };
    const id = 'msg_ctrl_test';
    const ts = '1700000000';
    const sig = signStandardWebhook(SECRET, id, ts, raw);

    const res = await controller.authWebhook(req, id, ts, sig);
    expect(res.outcome).toBe('recorded');
    if (res.outcome === 'recorded') createdNotifIds.add(res.record.id);
    expect(await countByDedupe(dedupe)).toBe(1);
  });
});
