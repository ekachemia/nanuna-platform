import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { ReceiptService } from './receipt.service.js';
import { EMAIL_SENDER } from './email/email-sender.js';
import { ResendEmailSender } from './email/resend-email-sender.js';

/**
 * notifications — transactional email (verification, confirmations, receipts) via Resend.
 * Internal leaf service (context/service_mapping.md §7).
 *
 * us_email_verification: the account-verification send RECORDER — driven by the
 * Supabase Auth Send-Email webhook; records the §M NOTIFICATIONS ledger + audit.
 * It does NOT call Resend for email_verification and never holds the token (D-1);
 * Supabase Auth sends that email via Resend SMTP (us_mother_signup D-3).
 *
 * us_receipt_email: the settlement-receipt SENDER — consumes billing.visit.settled
 * (us_close_visit) and sends an itemized, VAT-inclusive receipt via the EmailSender
 * port (Resend), recording a NOTIFICATIONS row (kind=settlement_receipt) + audit.
 */
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    ReceiptService,
    { provide: EMAIL_SENDER, useClass: ResendEmailSender },
  ],
  exports: [ReceiptService],
})
export class NotificationsModule {}
