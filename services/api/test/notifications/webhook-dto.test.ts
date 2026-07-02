import { describe, expect, it } from 'vitest';
import {
  AuthEmailWebhookPayload,
  dedupeKeyFor,
} from '../../src/modules/notifications/dto/notification.dto.js';
import {
  signHexBody,
  signStandardWebhook,
  verifyWebhookSignature,
} from '../../src/modules/notifications/webhook-signature.js';

// ---------------------------------------------------------------------------
// us_email_verification [layer=be] — pure unit tests: the webhook payload
// contract, the dedupe key, and HMAC signature verification. No DB.
// ---------------------------------------------------------------------------

const USER = '11111111-1111-1111-1111-111111111111';
const SENT_AT = '2026-06-26T10:00:00.000Z';
const SECRET = 'whsec_test_local_dev_secret_us_email_verification';

describe('AuthEmailWebhookPayload (typed contract)', () => {
  it('parses a valid signup webhook and normalizes the email (trim + lowercase)', () => {
    const parsed = AuthEmailWebhookPayload.parse({
      user_id: USER,
      email: '  Mother@Example.COM ',
      email_action_type: 'signup',
      sent_at: SENT_AT,
    });
    expect(parsed.email).toBe('mother@example.com');
    expect(parsed.email_action_type).toBe('signup');
    expect(parsed.sent_at).toBe(SENT_AT);
  });

  it('rejects a non-uuid user_id', () => {
    expect(
      AuthEmailWebhookPayload.safeParse({
        user_id: 'not-a-uuid',
        email: 'a@b.com',
        email_action_type: 'signup',
        sent_at: SENT_AT,
      }).success,
    ).toBe(false);
  });

  it('rejects a malformed email', () => {
    expect(
      AuthEmailWebhookPayload.safeParse({
        user_id: USER,
        email: 'not-an-email',
        email_action_type: 'signup',
        sent_at: SENT_AT,
      }).success,
    ).toBe(false);
  });

  it('rejects an unknown email_action_type', () => {
    expect(
      AuthEmailWebhookPayload.safeParse({
        user_id: USER,
        email: 'a@b.com',
        email_action_type: 'magic',
        sent_at: SENT_AT,
      }).success,
    ).toBe(false);
  });

  it('rejects a non-datetime sent_at', () => {
    expect(
      AuthEmailWebhookPayload.safeParse({
        user_id: USER,
        email: 'a@b.com',
        email_action_type: 'signup',
        sent_at: 'yesterday',
      }).success,
    ).toBe(false);
  });

  it('carries NO token/link field — the token is Supabase-managed (§M+2, D-1)', () => {
    const parsed = AuthEmailWebhookPayload.parse({
      user_id: USER,
      email: 'a@b.com',
      email_action_type: 'signup',
      sent_at: SENT_AT,
      token: 'should-be-stripped',
    } as Record<string, unknown>);
    expect(Object.keys(parsed)).not.toContain('token');
  });
});

describe('dedupeKeyFor (D-2 — keyed off values the webhook carries)', () => {
  it('composes email_verification:<user_id>:<sent_at>', () => {
    expect(dedupeKeyFor(USER, SENT_AT)).toBe(`email_verification:${USER}:${SENT_AT}`);
  });

  it('same send ⇒ same key (redelivery de-dupes); different sent_at ⇒ different key (resend)', () => {
    const a = dedupeKeyFor(USER, SENT_AT);
    const aAgain = dedupeKeyFor(USER, SENT_AT);
    const resend = dedupeKeyFor(USER, '2026-06-26T11:00:00.000Z');
    expect(a).toBe(aAgain);
    expect(a).not.toBe(resend);
  });
});

describe('verifyWebhookSignature (forgery/replay control)', () => {
  const rawBody = JSON.stringify({
    user_id: USER,
    email: 'a@b.com',
    email_action_type: 'signup',
    sent_at: SENT_AT,
  });

  it('accepts a valid Standard-Webhooks signature (v1,<base64>)', () => {
    const id = 'msg_abc';
    const ts = '1700000000';
    const sig = signStandardWebhook(SECRET, id, ts, rawBody);
    expect(verifyWebhookSignature(SECRET, rawBody, { id, timestamp: ts, signature: sig })).toBe(true);
  });

  it('accepts a valid plain hex-HMAC-of-body signature (custom hook fallback)', () => {
    const sig = signHexBody(SECRET, rawBody);
    expect(verifyWebhookSignature(SECRET, rawBody, { signature: sig })).toBe(true);
    expect(verifyWebhookSignature(SECRET, rawBody, { signature: `sha256=${sig}` })).toBe(true);
  });

  it('rejects a tampered body (signature no longer matches)', () => {
    const sig = signHexBody(SECRET, rawBody);
    const tampered = rawBody.replace('a@b.com', 'attacker@evil.com');
    expect(verifyWebhookSignature(SECRET, tampered, { signature: sig })).toBe(false);
  });

  it('rejects a wrong secret', () => {
    const sig = signHexBody('whsec_other', rawBody);
    expect(verifyWebhookSignature(SECRET, rawBody, { signature: sig })).toBe(false);
  });

  it('rejects a missing signature', () => {
    expect(verifyWebhookSignature(SECRET, rawBody, {})).toBe(false);
  });

  it('rejects when no secret is configured (default-deny)', () => {
    const sig = signHexBody(SECRET, rawBody);
    expect(verifyWebhookSignature(undefined, rawBody, { signature: sig })).toBe(false);
  });
});
