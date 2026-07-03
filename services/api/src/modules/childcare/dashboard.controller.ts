import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import {
  type ActivityEntry,
  type ActivityListResponse,
  type ChildCareCard,
  type DashboardResponse,
  LogActivityRequest,
} from './dto/dashboard.dto.js';

/**
 * childcare — the caregiver dashboard HTTP surface (us_nanuna_dashboard).
 *
 * Every route is nanuna-only: JwtAuthGuard resolves the Principal, RolesGuard +
 * @Roles('nanuna') is the AUTHORIZATION boundary (§3) — a mother/reception/admin is
 * rejected 403. The caregiver id is ALWAYS principal.userId (= auth.uid()), never a
 * body/query/path param; the :childId path is only a FILTER within her already-
 * scoped in_care set (IDOR-proof, AC-3 / EDGE-3). No route here reads or exposes any
 * billing/visit/money data (AC-5) — structurally, there is no such query.
 */
@Controller('v1/childcare')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('nanuna')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /** AC-1 / EDGE-1 / EDGE-4 — her currently-assigned in_care children (+ badges). */
  @Get('dashboard')
  list(@CurrentPrincipal() nanuna: Principal): Promise<DashboardResponse> {
    return this.dashboard.dashboard(nanuna);
  }

  /** AC-2 / AC-3 / EDGE-2 / EDGE-3 — care card; 403 if not her current in_care child. */
  @Get('dashboard/child/:childId')
  careCard(
    @Param('childId', new ParseUUIDPipe()) childId: string,
    @CurrentPrincipal() nanuna: Principal,
  ): Promise<ChildCareCard> {
    return this.dashboard.careCard(nanuna, childId);
  }

  /** AC-4 (recent-entries) — her recent activity for that child (scoped). */
  @Get('dashboard/child/:childId/activity')
  activityFeed(
    @Param('childId', new ParseUUIDPipe()) childId: string,
    @CurrentPrincipal() nanuna: Principal,
  ): Promise<ActivityListResponse> {
    return this.dashboard.activityFeed(nanuna, childId);
  }

  /** AC-4 — log a care note for an assigned child; empty note rejected (Zod). */
  @Post('activity')
  @HttpCode(HttpStatus.CREATED)
  logActivity(
    @Body(new ZodValidationPipe(LogActivityRequest)) body: LogActivityRequest,
    @CurrentPrincipal() nanuna: Principal,
  ): Promise<ActivityEntry> {
    return this.dashboard.logActivity(nanuna, body);
  }
}
