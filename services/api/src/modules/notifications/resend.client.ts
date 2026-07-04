import { Logger } from '@nestjs/common';

/**
 * Resend email seam (us_booking_confirmation_email — the FIRST notifications-owned
 * send; reused by us_receipt_email, tech.md DEP-3).
 *
 * The port is a narrow interface so tests inject a mock (never hit the real Resend
 * API) and the confirmation/reminder logic depends on the seam, not the SDK. The
 * `idempotencyKey` is passed straight through to Resend's Idempotency-Key so a
 * retry after an ambiguous response cannot double-send (tech.md D-5) — this,
 * together with the persisted NOTIFICATIONS.dedupe_key row, makes at-least-once
 * transport effectively exactly-once to the user.
 */
export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend Idempotency-Key = the NOTIFICATIONS dedupe_key (tech.md D-5). */
  idempotencyKey: string;
}

export interface SendEmailResult {
  id: string; // provider message id
}

/** The narrow email-send port. Implemented by ResendEmailClient; mocked in tests. */
export interface EmailSender {
  send(input: SendEmailInput): Promise<SendEmailResult>;
}

/** DI token for the EmailSender port. */
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

/** The from-address for transactional booking mail (env-overridable). */
const FROM_ADDRESS = process.env.NOTIFICATIONS_FROM_EMAIL ?? 'Nanuna <bookings@nanuna.app>';

/**
 * Production EmailSender backed by the Resend SDK. Constructed lazily from
 * RESEND_API_KEY so the module boots (and tests using a mock sender run) without a
 * key. Never called by tests (they inject a mock via EMAIL_SENDER).
 */
export class ResendEmailClient implements EmailSender {
  private readonly logger = new Logger(ResendEmailClient.name);
  // typed as unknown to avoid a hard import of the SDK at module-load in test paths.
  private client: { emails: { send: (...args: unknown[]) => Promise<unknown> } } | null = null;

  private async getClient() {
    if (this.client) return this.client;
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error('RESEND_API_KEY not set — cannot send transactional email');
    const { Resend } = await import('resend');
    this.client = new Resend(apiKey) as unknown as {
      emails: { send: (...args: unknown[]) => Promise<unknown> };
    };
    return this.client;
  }

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    const client = await this.getClient();
    const res = (await client.emails.send(
      {
        from: FROM_ADDRESS,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
      },
      // Resend takes the idempotency key as a request option (Idempotency-Key header).
      { idempotencyKey: input.idempotencyKey },
    )) as { data?: { id?: string } | null; error?: unknown };

    if (res.error) {
      const message = res.error instanceof Error ? res.error.message : JSON.stringify(res.error);
      throw new Error(`resend send rejected: ${message}`);
    }
    const id = res.data?.id;
    if (!id) throw new Error('resend send returned no message id');
    return { id };
  }
}
