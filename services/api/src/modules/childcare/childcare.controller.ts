import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ChildcareService } from './childcare.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import { CheckinRequest, type CheckinResponse } from './dto/checkin.dto.js';

/**
 * childcare — check-in & Nanuna assignment HTTP surface (us_child_checkin_assign).
 *
 * POST /v1/childcare/checkin is reception_admin/nanuna only (the §3/§7 staff
 * boundary): JwtAuthGuard resolves the Principal, RolesGuard + @Roles is the
 * AUTHORIZATION boundary — a mother is rejected 403 with NO write (AC-1, threat
 * model). The check-in actor is the authenticated staff member (principal.userId),
 * never a client-supplied id (§3). mother_id, the open visit_id, and the assigned
 * nanuna_id are ALL resolved server-side.
 *
 * The response is 200 with a per-child result array (AC-5): children resolve
 * independently, so the HTTP status is not a single win/lose — each child carries
 * its own outcome (checked_in / already_in_care / ratio_cap_reached /
 * child_archived / not_found). EDGE-3 (no open visit for the mother) is the one
 * whole-request refusal → 409 no_open_visit from the service.
 */
@Controller('v1/childcare/checkin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ChildcareController {
  constructor(private readonly childcare: ChildcareService) {}

  /**
   * AC-1..AC-5, EDGE-1..EDGE-4. Check one or more of a mother's present children
   * in and auto-assign a Nanuna under the ratio cap. reception_admin/nanuna only.
   */
  @Post()
  @Roles('reception_admin', 'nanuna')
  @HttpCode(HttpStatus.OK)
  checkin(
    @Body(new ZodValidationPipe(CheckinRequest)) body: CheckinRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<CheckinResponse> {
    return this.childcare.checkin(body.childIds, operator);
  }
}
