import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SchedulingService } from './scheduling.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import {
  CreateServiceRequest,
  type ListServicesResponse,
  ListStatus,
  type Service,
  UpdateServiceRequest,
} from './dto/service.dto.js';
import { effectiveListStatus } from './list-status.js';

/**
 * scheduling — service catalog HTTP surface (us_service_catalog).
 *
 * WRITES (create / edit / (de)activate / reactivate) are reception_admin/admin
 * ONLY: JwtAuthGuard resolves the Principal, and a per-method
 * @Roles('reception_admin','admin') is the AUTHORIZATION BOUNDARY (§3) — a mother
 * / nanuna is rejected with 403 and NO write (threat model: price tampering). RLS
 * on public.services (migration 0007) is the data-layer backstop (D-3). The audit
 * actor is the authenticated operator (principal.userId, from the session), never
 * a client-supplied id (§M+2).
 *
 * READS (GET list) are the BOOKING-FORM SOURCE (us_service_catalog AC-4,
 * us_book_appointment DEP-1): an authenticated `mother` may read the catalog too,
 * so the class-level @Roles admits mother alongside operators (the per-method
 * @Roles on the writes overrides back to operator-only). A mother is scoped to the
 * ACTIVE set only (effectiveListStatus) — she can never widen to inactive/all via
 * ?status=. RLS already permits an authenticated read (services-rls.test.ts); this
 * relaxes only the controller GET guard to match that intent.
 *
 * DELETE soft-deactivates (active = false) — never a hard delete (D-1). Catalog
 * edits never re-price existing BOOKINGS (D-2). price_gel is tetri (§M+1).
 *
 * NOTE: AC-4's booking-time rejection of an inactive service is enforced by the
 * booking stories (us_book_appointment / us_walk_in_booking, RISK-1); this story
 * sets the `active` flag and exposes the filtered active list.
 */
@Controller('v1/scheduling/services')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('mother', 'reception_admin', 'admin')
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  /** AC-1 + EDGE-1/EDGE-2. Create a service (active = true). 201 Created. Operator-only. */
  @Post()
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(CreateServiceRequest)) body: CreateServiceRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.create(body, operator);
  }

  /**
   * List semantics. status=active (default) | inactive | all. 200 OK. The
   * booking-form source: a mother may read but is forced to the ACTIVE set
   * (AC-4); operators keep inactive/all for catalog management.
   */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(
    @Query('status', new ZodValidationPipe(ListStatus)) status: ListStatus,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ListServicesResponse> {
    return this.scheduling.list(effectiveListStatus(status, principal));
  }

  /** AC-2 + EDGE-4. Partial edit; no re-pricing of existing bookings (D-2). 200 OK. Operator-only. */
  @Patch(':id')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateServiceRequest)) body: UpdateServiceRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.update(id, body, operator);
  }

  /** AC-3 + EDGE-3. DELETE = deactivate (soft, active = false); never hard. 200 OK. Operator-only. */
  @Delete(':id')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.deactivate(id, operator);
  }

  /** AC-5. Reactivate (active = true); reappears in the bookable list. 200 OK. Operator-only. */
  @Post(':id/activate')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.reactivate(id, operator);
  }
}
