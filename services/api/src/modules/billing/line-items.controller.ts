import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { LineItemsService } from './line-items.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import { PostChargeRequest, type LineItemDto } from './dto/line-item.dto.js';

/**
 * billing — post charges to the tab HTTP surface (us_post_charges).
 *
 * POST /v1/billing/visits/:id/line-items is reception_admin/admin only (the §3
 * write boundary): JwtAuthGuard resolves the Principal, RolesGuard + @Roles is
 * the AUTHORIZATION boundary — a mother / nanuna is rejected 403 with NO write
 * (AC-4, threat model). The charge attaches only to an OPEN visit (409
 * visit_not_open otherwise, EDGE-3) and only an active catalog item is postable
 * (409 item_unavailable, EDGE-4). The amount is SNAPSHOTTED server-side from the
 * catalog row (D-3) — the body never carries a price. created_by / audit actor is
 * the authenticated operator (principal.userId), never a client-supplied id (§3).
 *
 * GET /v1/billing/visits/:id/line-items serves the tab. Operators read across
 * mothers; a mother's own-tab read is scoped to her session principal in the
 * service. RLS (0014) is a backstop for direct-to-Supabase access from a
 * browser, NOT for this path — the API queries as the service role.
 *
 * Event-driven service/childcare charges (AC-2/AC-3) arrive via the in-process
 * event seam into LineItemsService, not this HTTP surface (D-2).
 */
@Controller('v1/billing/visits/:id/line-items')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LineItemsController {
  constructor(private readonly lineItems: LineItemsService) {}

  /**
   * AC-1, EDGE-3/EDGE-4. Reception posts a cafe/retail charge to the open visit.
   * 201 with the created line item. reception_admin/admin only (AC-4).
   */
  @Post()
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.CREATED)
  post(
    @Param('id', new ParseUUIDPipe()) visitId: string,
    @Body(new ZodValidationPipe(PostChargeRequest)) body: PostChargeRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<LineItemDto> {
    return this.lineItems.postCharge(visitId, body.catalogItemId, body.quantity, operator);
  }

  /**
   * List the line items on a visit (the tab). Operators (reception_admin/admin)
   * read across mothers; a mother may read only her OWN visit — the service
   * checks that against the session principal, because RLS does NOT apply to
   * queries this API makes (it connects as the service role). See
   * LineItemsService.listForVisit.
   */
  @Get()
  @Roles('reception_admin', 'admin', 'mother')
  @HttpCode(HttpStatus.OK)
  list(
    @Param('id', new ParseUUIDPipe()) visitId: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<LineItemDto[]> {
    return this.lineItems.listForVisit(visitId, principal);
  }
}
