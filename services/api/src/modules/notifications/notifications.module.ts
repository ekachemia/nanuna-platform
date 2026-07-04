import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { BookingNotificationsService, BOOKING_STATE_READER, CLOCK, systemClock } from './booking-notifications.service.js';
import { SchedulingBookingStateReader } from './booking-state.reader.js';
import { EMAIL_SENDER, ResendEmailClient } from './resend.client.js';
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
 * reaper, D-3 / D-5). EMAIL_SENDER is the Resend seam (mocked in tests);
 * BOOKING_STATE_READER re-validates scheduling state at fire time (AC-4).
 */
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    BookingNotificationsService,
    ReminderWorker,
    { provide: EMAIL_SENDER, useClass: ResendEmailClient },
    { provide: BOOKING_STATE_READER, useClass: SchedulingBookingStateReader },
    { provide: CLOCK, useValue: systemClock },
  ],
})
export class NotificationsModule {}
