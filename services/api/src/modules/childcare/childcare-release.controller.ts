import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ChildcareReleaseService } from './childcare-release.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import { ReleaseRequest, type ReleaseResponse } from './dto/release.dto.js';

/**
 * childcare — release-to-registered-mother HTTP surface (us_child_release).
 *
 * POST /v1/childcare/release is reception_admin/nanuna only (the §3/§7 staff
 * boundary who physically hands the child over): JwtAuthGuard resolves the
 * Principal, RolesGuard + @Roles is the operator boundary — a mother/anon caller is
 * rejected 403 with NO write. But the AUTHORIZATION THAT RELEASES is the mother
 * confirm token, not the operator role (§M+3.5): the service refuses unless the
 * submitted token is bound to this child's registered mother, unexpired, and
 * unconsumed. No other path releases a child (AC-3); no operator override (D-4).
 *
 * The response is always 200 with a neutral result union (released /
 * already_released / refused) — a refusal is a business outcome, not an error, and
 * is deliberately non-disclosing (EDGE-1, D-5). The raw confirmToken is never
 * echoed or logged.
 */
@Controller('v1/childcare/release')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ChildcareReleaseController {
  constructor(private readonly release: ChildcareReleaseService) {}

  /** AC-1..AC-5, EDGE-1..EDGE-4. Release one child to the registered mother. */
  @Post()
  @Roles('reception_admin', 'nanuna')
  @HttpCode(HttpStatus.OK)
  releaseChild(
    @Body(new ZodValidationPipe(ReleaseRequest)) body: ReleaseRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<ReleaseResponse> {
    return this.release.release(body.childId, body.confirmToken, operator);
  }
}
