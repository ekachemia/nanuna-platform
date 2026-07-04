/**
 * EmailSender — the notifications provider PORT (us_receipt_email).
 *
 * A thin seam over the transactional email provider (Resend, per CLAUDE.md Stack)
 * so the receipt service depends on an interface, not the SDK. This is the mirror
 * of the recorder pattern (us_email_verification records a Supabase-owned send);
 * here the notifications service is the ACTUAL sender, so it needs an outbound port.
 * Tests inject a fake that captures the request instead of hitting Resend.
 */

export interface SendEmailRequest {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** provider-level idempotency key = the notification dedupe_key (tech.md). */
  idempotencyKey: string;
}

export interface SendEmailResult {
  /** provider message id when accepted. */
  id: string;
}

export interface EmailSender {
  /**
   * Submit one email for delivery. Resolves on provider ACCEPT; REJECTS (throws)
   * on provider reject/timeout/bounce so the caller records status=failed
   * (AC-4/EDGE-2/EDGE-5). Never mutates any visit/payment state.
   */
  send(req: SendEmailRequest): Promise<SendEmailResult>;
}

/** DI token for the EmailSender port. */
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');
