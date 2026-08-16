import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { ReceiptService } from './receipt.service.js';
import { EMAIL_SENDER as RECEIPT_EMAIL_SENDER } from './email/email-sender.js';
import { ResendEmailSender } from './email/resend-email-sender.js';
import { BookingNotificationsService, BOOKING_STATE_READER, CLOCK, systemClock } from './booking-notifications.service.js';
import { SchedulingBookingStateReader } from './booking-state.reader.js';
import { EMAIL_SENDER as BOOKING_EMAIL_SENDER, ResendEmailClient } from './resend.client.js';
import { ReminderWorker } from './reminder.worker.js';

/**
 * notifications — transactional email (verification, confirmations, receipts) via Resend.
 * Internal leaf service (context/service_mapping.md §7).
 *
 * us_email_verification: the account-verification send RECORDER — driven by the
 * Supabase Auth Send-Email webhook; records the §M NOTIFICATIONS ledger + audit.
 * It does NOT call Resend for email_verification and never holds the token (D-1);
 * Supabase Auth sends that email via Resend SMTP (us_mother_signup D-3).
 *
 * us_booking_confirmation_email: the FIRST notifications-owned send — consumes
 * scheduling's booking events to send a confirmation immediately and schedule a
 * 2h-before reminder fired by ReminderWorker (claim → commit → send → confirm +
 * reaper, D-3 / D-5). BOOKING_EMAIL_SENDER is the Resend seam (mocked in tests);
 * BOOKING_STATE_READER re-validates scheduling state at fire time (AC-4).
 *
 * us_receipt_email: the settlement-receipt SENDER — consumes billing.visit.settled
 * (us_close_visit) and sends an itemized, VAT-inclusive receipt via its own
 * EmailSender port (RECEIPT_EMAIL_SENDER → ResendEmailSender), recording a
 * NOTIFICATIONS row (kind=settlement_receipt) + audit.
 *
 * NOTE: the two send seams (booking vs receipt) are distinct DI symbols — both
 * literally named EMAIL_SENDER in their own module — so each provider is registered
 * against its own token; the imports are aliased here to keep them distinct.
 */
@Module({
  // IdentityModule exports the authz spine (JwtAuthGuard/RolesGuard) used to
  // restrict GET /v1/notifications/:id to staff.
  imports: [IdentityModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    ReceiptService,
    { provide: RECEIPT_EMAIL_SENDER, useClass: ResendEmailSender },
    BookingNotificationsService,
    ReminderWorker,
    { provide: BOOKING_EMAIL_SENDER, useClass: ResendEmailClient },
    { provide: BOOKING_STATE_READER, useClass: SchedulingBookingStateReader },
    { provide: CLOCK, useValue: systemClock },
  ],
  exports: [ReceiptService],
})
export class NotificationsModule {}
