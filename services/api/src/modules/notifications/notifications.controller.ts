import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { JwtAuthGuard, Roles, RolesGuard } from '../identity/auth/index.js';
import {
  AuthEmailWebhookPayload,
  type GetNotificationResponse,
  type RecordAuthEmailResult,
} from './dto/notification.dto.js';
import {
  verifyWebhookSignature,
  WEBHOOK_ID_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from './webhook-signature.js';

/**
 * notifications — internal, event-driven HTTP surface (us_email_verification).
 *
 * There is NO mother-facing UI (leaf service, side: system). Two internal routes:
 *   - POST /v1/notifications/auth-webhook — the Supabase Auth Send-Email webhook
 *     (the real producer). Signature verified BEFORE any write (forgery/replay
 *     control, threat model); then the recorder writes the NOTIFICATIONS ledger row
 *     + audit entry. No JWT/RolesGuard — the auth boundary here is the SIGNATURE,
 *     not a session (the caller is Supabase, not a mother).
 *   - GET  /v1/notifications/:id — internal support/operator visibility into a send
 *     record's status (queued/sent/failed).
 *
 * The verification token/link is never accepted, stored, or logged (§M+2, D-1) —
 * it is Supabase-managed and not in the webhook payload.
 */

/**
 * Minimal shape of the request we need — Nest populates `rawBody` when the app is
 * created with `{ rawBody: true }` (main.ts). Typed locally to avoid a direct
 * `express` type dependency in this leaf module.
 */
interface RawBodyRequest {
  rawBody?: Buffer;
}

@Controller('v1/notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /**
   * Supabase Auth Send-Email webhook. Verifies the HMAC signature over the RAW
   * request body with SUPABASE_AUTH_WEBHOOK_SECRET; an absent/invalid signature ⇒
   * 403 and NOTHING is written (AC-4 forgery/replay control). On a valid signature
   * the payload is Zod-validated and the recorder runs (idempotent, D-2). Returns
   * 202 Accepted (recording is off the signup critical path, NFR-1).
   */
  @Post('auth-webhook')
  @HttpCode(HttpStatus.ACCEPTED)
  async authWebhook(
    @Req() req: RawBodyRequest,
    @Headers(WEBHOOK_ID_HEADER) webhookId: string | undefined,
    @Headers(WEBHOOK_TIMESTAMP_HEADER) webhookTimestamp: string | undefined,
    @Headers(WEBHOOK_SIGNATURE_HEADER) webhookSignature: string | undefined,
  ): Promise<RecordAuthEmailResult> {
    // Raw body is required to verify the signature over the exact bytes Supabase
    // signed (rawBody: true in main.ts). If it is missing we cannot verify ⇒ deny.
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : undefined;
    const secret = process.env.SUPABASE_AUTH_WEBHOOK_SECRET;

    const ok =
      rawBody !== undefined &&
      verifyWebhookSignature(secret, rawBody, {
        id: webhookId,
        timestamp: webhookTimestamp,
        signature: webhookSignature,
      });

    if (!ok) {
      // Forgery/replay control: reject before any write. No detail leaked.
      throw new ForbiddenException({ status: 'invalid_signature' });
    }

    // Signature verified ⇒ trust + validate the payload shape.
    const parsed = AuthEmailWebhookPayload.parse(JSON.parse(rawBody!));
    return this.notifications.recordAuthEmail(parsed);
  }

  /**
   * GET /v1/notifications/:id — internal send-record inspection (support). 200 OK.
   *
   * STAFF ONLY. The record carries the recipient's email address and mother_id,
   * so it must not be readable by an anonymous caller who happens to hold an id.
   * Guarded per-method rather than per-controller: the webhook above authenticates
   * by HMAC signature, not by session, and must stay open to Supabase.
   */
  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  getById(@Param('id', ParseUUIDPipe) id: string): Promise<GetNotificationResponse> {
    return this.notifications.getById(id);
  }
}
