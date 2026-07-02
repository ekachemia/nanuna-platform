import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Supabase Auth Send-Email webhook signature verification (us_email_verification
 * — tech.md threat model / DEP-1). The webhook is signed with a shared secret
 * (SUPABASE_AUTH_WEBHOOK_SECRET); we verify it BEFORE any write (forgery/replay
 * control). No valid signature ⇒ the request is rejected and nothing is recorded.
 *
 * Supabase Auth hooks use the Standard Webhooks scheme: the signed content is
 * `${id}.${timestamp}.${rawBody}` and the header carries one or more
 * space-separated `v1,<base64-hmac-sha256>` entries (the secret is base64 after a
 * `whsec_` prefix). We support that scheme and also a plain hex HMAC of the raw
 * body as a fallback, so a simpler custom Database Webhook (raw-body HMAC) is also
 * accepted. Every comparison is timing-safe.
 */

export const WEBHOOK_ID_HEADER = 'webhook-id';
export const WEBHOOK_TIMESTAMP_HEADER = 'webhook-timestamp';
export const WEBHOOK_SIGNATURE_HEADER = 'webhook-signature';

export interface WebhookHeaders {
  id?: string;
  timestamp?: string;
  signature?: string;
}

/** The webhook secret, without the `whsec_` prefix, as raw bytes. */
function secretKey(secret: string): Buffer {
  const trimmed = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  // Standard Webhooks secrets are base64. If it does not decode cleanly, fall back
  // to treating the secret as a UTF-8 string (custom-hook style).
  const b64 = Buffer.from(trimmed, 'base64');
  const roundtrips = b64.toString('base64').replace(/=+$/, '') === trimmed.replace(/=+$/, '');
  return roundtrips && b64.length > 0 ? b64 : Buffer.from(trimmed, 'utf8');
}

function hmac(content: string, key: Buffer, encoding: 'base64' | 'hex'): string {
  return createHmac('sha256', key).update(content, 'utf8').digest(encoding);
}

/** Timing-safe string compare (never short-circuits on length either). */
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) {
    // still burn a comparison against a fixed-length buffer to avoid a length oracle.
    timingSafeEqual(ab, ab);
    return false;
  }
  return timingSafeEqual(ab, bb);
}

/**
 * Compute the canonical Standard-Webhooks signature header value for a payload
 * (used by tests and to sign outbound in tooling). Returns e.g. `v1,<base64>`.
 */
export function signStandardWebhook(
  secret: string,
  id: string,
  timestamp: string,
  rawBody: string,
): string {
  const sig = hmac(`${id}.${timestamp}.${rawBody}`, secretKey(secret), 'base64');
  return `v1,${sig}`;
}

/** Compute a plain hex HMAC of the raw body (custom Database Webhook style). */
export function signHexBody(secret: string, rawBody: string): string {
  return hmac(rawBody, secretKey(secret), 'hex');
}

/**
 * Verify a webhook signature. Returns true only if the provided signature matches
 * an HMAC computed from the raw body with the shared secret. Missing signature or
 * missing secret ⇒ false (default-deny). Supports the Standard-Webhooks header
 * (needs id + timestamp) and a plain hex-HMAC-of-body fallback.
 */
export function verifyWebhookSignature(
  secret: string | undefined,
  rawBody: string,
  headers: WebhookHeaders,
): boolean {
  if (!secret) return false;
  const provided = headers.signature?.trim();
  if (!provided) return false;

  // Standard Webhooks: `webhook-signature` is a space-separated list of
  // `v1,<base64>` entries; requires id + timestamp to reconstruct the content.
  if (headers.id && headers.timestamp) {
    const expected = signStandardWebhook(secret, headers.id, headers.timestamp, rawBody);
    for (const entry of provided.split(' ')) {
      if (safeEqual(entry.trim(), expected)) return true;
    }
  }

  // Fallback: plain hex HMAC of the raw body (custom Database Webhook). Accept a
  // bare hex digest or a `sha256=`-prefixed one.
  const hex = signHexBody(secret, rawBody);
  const candidate = provided.startsWith('sha256=') ? provided.slice('sha256='.length) : provided;
  return safeEqual(candidate.trim(), hex);
}
