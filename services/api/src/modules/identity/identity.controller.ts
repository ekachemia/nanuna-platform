import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotImplementedException,
  Post,
} from '@nestjs/common';
import { IdentityService } from './identity.service.js';
import {
  ResendVerificationRequest,
  type ResendVerificationResponse,
  SignupRequest,
  type SignupResponse,
} from './dto/signup.dto.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

/**
 * identity HTTP surface.
 *
 * signup + verify/resend implemented per stories/us_mother_signup/tech.md
 * (Supabase Auth + public.users trigger + Resend SMTP). Auth internals
 * (password hash, verification token, session) are owned by Supabase Auth.
 */
@Controller('v1/identity')
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  /**
   * Mother self-signup. Normalizes email (Zod), explicitly rejects an
   * already-registered email (AC-4 / D-2), creates the unconfirmed account
   * (trigger mints public.users role='mother'), and writes a redacted
   * user.signup audit row. 202 Accepted (verification is async).
   */
  @Post('signup')
  @HttpCode(HttpStatus.ACCEPTED)
  signup(
    @Body(new ZodValidationPipe(SignupRequest)) body: SignupRequest,
  ): Promise<SignupResponse> {
    return this.identity.signup(body);
  }

  // Verification is completed client-side against Supabase with the emailed
  // token_hash (auth.verifyOtp) and the user.email_verified audit is written by a
  // Supabase auth hook (D-3). This server route is reserved for a future
  // server-side verify; not part of us_mother_signup.
  @Get('verify')
  verify(): never {
    throw new NotImplementedException('GET /v1/identity/verify — see stories/us_mother_signup/tech.md');
  }

  /** Resend the verification email; rotates the Supabase token (AC-5). 202 Accepted. */
  @Post('verify/resend')
  @HttpCode(HttpStatus.ACCEPTED)
  resendVerification(
    @Body(new ZodValidationPipe(ResendVerificationRequest)) body: ResendVerificationRequest,
  ): Promise<ResendVerificationResponse> {
    return this.identity.resendVerification(body);
  }

  // TODO(us_mother_login): reject sign-in when email_confirmed_at IS NULL (AC-3 invariant
  // established in us_mother_signup). See stories/us_mother_login/tech.md when authored.
  @Post('login')
  login(): never {
    throw new NotImplementedException('POST /v1/identity/login — see stories/us_mother_login/tech.md');
  }
}
