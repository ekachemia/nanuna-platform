import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

/**
 * notifications — transactional email (verification, confirmations, receipts) via Resend.
 * Internal leaf service (context/service_mapping.md §7).
 *
 * us_email_verification: the account-verification send RECORDER — driven by the
 * Supabase Auth Send-Email webhook; records the §M NOTIFICATIONS ledger + audit.
 * It does NOT call Resend for email_verification and never holds the token (D-1);
 * Supabase Auth sends that email via Resend SMTP (us_mother_signup D-3).
 */
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
})
export class NotificationsModule {}
