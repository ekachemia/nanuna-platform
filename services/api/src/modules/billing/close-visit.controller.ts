import { Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { CloseVisitService } from './close-visit.service.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import type { CloseVisitResponse, MarkVisitPaidResponse } from './dto/close-visit.dto.js';

/**
 * billing — close & settle the VISIT spine HTTP surface (us_close_visit).
 *
 * Two endpoints with DIFFERENT authz (tech.md §Proposed Approach):
 *
 *  POST /v1/billing/visits/:id/close     — finalize the tab (open → closed).
 *    reception_admin/admin ONLY (§3, AC-5). The §10 in-care safety gate + the
 *    non-voided sum + the audit + the event all run server-side. closed_by is the
 *    authenticated operator, never client input.
 *
 *  POST /v1/billing/visits/:id/mark-paid — record desk payment (closed → settled).
 *    The mother for HER OWN visit OR reception_admin/admin for any visit (§3, D-6).
 *    @Roles admits all three; the service does the ownership re-check
 *    (visit.mother_id = auth.uid()) so a mother on another mother's visit ⇒ 403
 *    (RLS own-row is the data-layer backstop). settled_by is the session actor.
 */
@Controller('v1/billing/visits')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CloseVisitController {
  constructor(private readonly closeVisit: CloseVisitService) {}

  /**
   * AC-1/AC-3/AC-4/AC-5. Close the mother's open visit. 200 on both a real close
   * (`closed:true`, audit + event fired) and an idempotent no-op (`closed:false`).
   * 409 children_in_care when the §10 safety gate blocks (AC-3). operator-only.
   */
  @Post(':id/close')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  close(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<CloseVisitResponse> {
    return this.closeVisit.closeVisit(id, operator);
  }

  /**
   * AC-2/AC-5. Record the MVP desk payment on a closed visit. 200 on both a real
   * settle (`settled:true`, audit + event fired) and an idempotent no-op
   * (`settled:false`). 409 visit_not_closed on a still-open visit (EDGE-7); 403
   * when a mother targets another mother's visit (§3). mother-own OR operator.
   */
  @Post(':id/mark-paid')
  @Roles('mother', 'reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  markPaid(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentPrincipal() actor: Principal,
  ): Promise<MarkVisitPaidResponse> {
    return this.closeVisit.markVisitPaid(id, actor);
  }
}
