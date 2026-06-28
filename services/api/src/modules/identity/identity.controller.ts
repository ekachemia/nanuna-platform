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
import {
  ForgotPasswordRequest,
  type ForgotPasswordResponse,
  LoginRequest,
  type LoginResult,
  ResetPasswordRequest,
  type ResetResult,
} from './dto/login.dto.js';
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

  /**
   * Mother login (us_mother_login). Normalizes email (Zod), enforces the
   * per-account lockout (5 fails / 15-min auto-unlock, atomic), blocks sign-in
   * until the email is verified (AC-2), and on success returns the Supabase JWT
   * session (role + sub = mother_id). Every outcome is audited (§M+2); the
   * password is never logged. The discriminated LoginResult carries the outcome;
   * HTTP stays 200 so failure shapes (wrong-password vs unknown-email) are
   * indistinguishable to the client (anti-enumeration, AC-3).
   */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body(new ZodValidationPipe(LoginRequest)) body: LoginRequest,
  ): Promise<LoginResult> {
    return this.identity.login(body);
  }

  /**
   * Forgot-password (AC-5 / EDGE-1). Always returns the neutral
   * `reset_email_sent` whether or not the account exists (anti-enumeration);
   * Supabase issues the single-use 24h recovery token + sends via Resend.
   */
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(
    @Body(new ZodValidationPipe(ForgotPasswordRequest)) body: ForgotPasswordRequest,
  ): Promise<ForgotPasswordResponse> {
    return this.identity.forgotPassword(body);
  }

  /**
   * Reset-password (AC-6 / EDGE-2). Called with a Supabase recovery-session
   * access token (obtained client-side via verifyOtp recovery). Sets the new
   * password (min 8), clears the lockout, and audits completion. An
   * expired/used/invalid recovery token changes no password.
   */
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(
    @Body(new ZodValidationPipe(ResetPasswordRequest)) body: ResetPasswordRequest,
  ): Promise<ResetResult> {
    return this.identity.resetPassword(body);
  }
}
