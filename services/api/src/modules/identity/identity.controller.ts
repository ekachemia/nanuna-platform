import { Controller, Get, NotImplementedException, Post } from '@nestjs/common';

/**
 * identity HTTP surface.
 *
 * Routes are STUBBED (501 Not Implemented). Implement per the typed contract in
 * stories/us_mother_signup/tech.md (Supabase Auth + public.users trigger + Resend SMTP).
 * Auth itself (password hash, verification token, session) is owned by Supabase Auth (GoTrue).
 */
@Controller('v1/identity')
export class IdentityController {
  // TODO(us_mother_signup): normalize email, pre-check public.users (AC-4 / D-2),
  // call Supabase auth.signUp, write AUDIT_LOG user.signup (password redacted).
  // Contract: SignupRequest -> SignupResponse. See stories/us_mother_signup/tech.md.
  @Post('signup')
  signup(): never {
    throw new NotImplementedException('POST /v1/identity/signup — see stories/us_mother_signup/tech.md');
  }

  // TODO(us_mother_signup): verification is completed client-side against Supabase
  // with the emailed token_hash (auth.verifyOtp). This route reserves the server path
  // if/when a server-side verify is needed. See stories/us_mother_signup/tech.md.
  @Get('verify')
  verify(): never {
    throw new NotImplementedException('GET /v1/identity/verify — see stories/us_mother_signup/tech.md');
  }

  // TODO(us_mother_signup): call Supabase auth.resend({ type: 'signup', email }) — rotates
  // the token (prior link invalidated). Rate-limited. See stories/us_mother_signup/tech.md.
  @Post('verify/resend')
  resendVerification(): never {
    throw new NotImplementedException(
      'POST /v1/identity/verify/resend — see stories/us_mother_signup/tech.md',
    );
  }

  // TODO(us_mother_login): reject sign-in when email_confirmed_at IS NULL (AC-3 invariant
  // established in us_mother_signup). See stories/us_mother_login/tech.md when authored.
  @Post('login')
  login(): never {
    throw new NotImplementedException('POST /v1/identity/login — see stories/us_mother_login/tech.md');
  }
}
