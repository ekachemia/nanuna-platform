import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { BillingService } from './billing.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import { OpenVisitRequest, type OpenVisitResponse, type VisitDto } from './dto/visit.dto.js';

/**
 * Minimal structural view of the HTTP response — just the `status(code)` setter
 * we need to switch 201 (create) vs 200 (reuse). Avoids a compile-time dependency
 * on @types/express (not installed); the runtime object is the Express response.
 */
interface StatusSettableResponse {
  status(code: number): unknown;
}

/**
 * billing — the VISIT spine HTTP surface (us_open_visit).
 *
 * POST /v1/billing/visits is reception_admin/admin only (the §3 write boundary):
 * JwtAuthGuard resolves the Principal, RolesGuard + @Roles is the AUTHORIZATION
 * boundary — a mother / nanuna is rejected 403 with NO write (AC-4, threat
 * model). The audit actor + opened_by is the authenticated operator
 * (principal.userId), never a client-supplied id (§3).
 *
 * Open is idempotent (AC-2/AC-3): 201 on a genuine create, 200 when an existing
 * open visit is reused — the single-open guarantee is the DB partial-unique index
 * (§M+3.2), not app logic.
 *
 * GET /v1/billing/visits/me lets a MOTHER read HER OWN open visit (@Roles
 * 'mother'); the tenant scope is her session motherId, backed by RLS (0009).
 */
@Controller('v1/billing/visits')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  /**
   * AC-1/AC-2/AC-3, EDGE-1/2/3. Open (or reuse) the mother's single open visit.
   * 201 when newly created (audit + event fired); 200 when an existing open visit
   * is reused (created:false, no audit/event). reception_admin/admin only (AC-4).
   */
  @Post()
  @Roles('reception_admin', 'admin')
  async open(
    @Body(new ZodValidationPipe(OpenVisitRequest)) body: OpenVisitRequest,
    @CurrentPrincipal() operator: Principal,
    @Res({ passthrough: true }) res: StatusSettableResponse,
  ): Promise<OpenVisitResponse> {
    const result = await this.billing.openVisit(body.motherId, operator);
    // 201 on a genuine create; 200 on reuse (AC-2/AC-3).
    res.status(result.created ? HttpStatus.CREATED : HttpStatus.OK);
    return result;
  }

  /**
   * A mother reads HER OWN open visit (the tab she is charged on). Tenant scope
   * is her session motherId (§3), never a client id. 200 with the visit, or 404
   * if she has no open visit. mother role only.
   */
  @Get('me')
  @Roles('mother')
  @HttpCode(HttpStatus.OK)
  getOwn(@CurrentPrincipal() operator: Principal): Promise<VisitDto> {
    return this.billing.getOwnOpenVisit(operator);
  }
}
