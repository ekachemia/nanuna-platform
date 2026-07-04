import {
  Body,
  Controller,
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
import { VoidLineItemRequest, type VoidLineItemResponse } from './dto/line-item.dto.js';

/**
 * billing — void a line item pre-settlement HTTP surface (us_void_line_item).
 *
 * POST /v1/billing/line-items/:id/void is reception_admin/admin only (the §3
 * write boundary, AC-5): JwtAuthGuard resolves the Principal, RolesGuard + @Roles
 * is the AUTHORIZATION boundary — a mother / nanuna is rejected 403 with NO write.
 * The void applies only while the parent visit is status='open' (pre-settlement);
 * a settled/payment_pending visit's item is rejected 409 visit_settled (the
 * correction is a refund, us_refund) (AC-3, EDGE-1). The reason is required and
 * trimmed non-empty by Zod before any DB work (AC-2, EDGE-3). voided_by / audit
 * actor is the authenticated operator (principal.userId), never client input (§3).
 * Re-voiding an already-voided item is an idempotent no-op (voided:false) (AC-5,
 * EDGE-4).
 *
 * This is a separate controller from LineItemsController because the void route
 * is keyed on the line-item id (not the visit id) — a different base path.
 */
@Controller('v1/billing/line-items')
@UseGuards(JwtAuthGuard, RolesGuard)
export class VoidLineItemController {
  constructor(private readonly lineItems: LineItemsService) {}

  /**
   * AC-1..AC-5. Void a line item pre-settlement. 200 with the voided row and a
   * `voided` flag (false on the idempotent no-op). reception_admin/admin only.
   */
  @Post(':id/void')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  void(
    @Param('id', new ParseUUIDPipe()) lineItemId: string,
    @Body(new ZodValidationPipe(VoidLineItemRequest)) body: VoidLineItemRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<VoidLineItemResponse> {
    return this.lineItems.voidLineItem(lineItemId, body.reason, operator);
  }
}
