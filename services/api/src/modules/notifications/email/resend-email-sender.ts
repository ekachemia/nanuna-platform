import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';
import type { EmailSender, SendEmailRequest, SendEmailResult } from './email-sender.js';

/**
 * Resend adapter for the EmailSender port (CLAUDE.md Stack — Resend is v1's only
 * transactional email channel). Uses the `resend` SDK (already a declared api dep).
 *
 * Config from env:
 *   RESEND_API_KEY — Resend API key (server-side only).
 *   EMAIL_FROM     — verified sender address (e.g. 'Nanuna <receipts@…>').
 *
 * The provider's own idempotency header keys off the notification dedupe_key so a
 * retried send never double-delivers at the provider either. A reject/error throws,
 * which the caller records as status=failed (AC-4) — settlement is never touched.
 */
@Injectable()
export class ResendEmailSender implements EmailSender {
  private readonly logger = new Logger(ResendEmailSender.name);
  private readonly client: Resend;
  private readonly from: string;

  constructor() {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      throw new Error('RESEND_API_KEY is not set — see services/api/.env.example');
    }
    this.from = process.env.EMAIL_FROM ?? 'Nanuna <receipts@nanuna.app>';
    this.client = new Resend(apiKey);
  }

  async send(req: SendEmailRequest): Promise<SendEmailResult> {
    const { data, error } = await this.client.emails.send(
      {
        from: this.from,
        to: req.to,
        subject: req.subject,
        html: req.html,
        text: req.text,
      },
      // Provider-level idempotency: keyed off the notification dedupe_key so a
      // retried send is de-duped at Resend as well as in our ledger.
      { idempotencyKey: req.idempotencyKey },
    );

    if (error || !data) {
      const reason = error?.message ?? 'resend returned no data';
      // Do NOT log the recipient/body — surface only the provider error (§M+2).
      this.logger.warn(`resend send rejected: ${reason}`);
      throw new Error(reason);
    }

    return { id: data.id };
  }
}
