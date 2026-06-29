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

/**
 * scheduling — service catalog HTTP surface (us_service_catalog).
 *
 * ALL routes are reception_admin/admin only: JwtAuthGuard resolves the Principal,
 * RolesGuard + @Roles('reception_admin','admin') is the AUTHORIZATION BOUNDARY
 * (§3) — a mother / nanuna is rejected with 403 and NO write (threat model). RLS
 * on public.services (migration 0007) is the data-layer backstop (D-3). The audit
 * actor is the authenticated operator (principal.userId, from the session), never
 * a client-supplied id (§M+2).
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
@Roles('reception_admin', 'admin')
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  /** AC-1 + EDGE-1/EDGE-2. Create a service (active = true). 201 Created. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(CreateServiceRequest)) body: CreateServiceRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.create(body, operator);
  }

  /** AC-3/AC-5 list semantics. status=active (default) | inactive | all. 200 OK. */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(
    @Query('status', new ZodValidationPipe(ListStatus)) status: ListStatus,
  ): Promise<ListServicesResponse> {
    return this.scheduling.list(status);
  }

  /** AC-2 + EDGE-4. Partial edit; no re-pricing of existing bookings (D-2). 200 OK. */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateServiceRequest)) body: UpdateServiceRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.update(id, body, operator);
  }

  /** AC-3 + EDGE-3. DELETE = deactivate (soft, active = false); never hard. 200 OK. */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.deactivate(id, operator);
  }

  /** AC-5. Reactivate (active = true); reappears in the bookable list. 200 OK. */
  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Service> {
    return this.scheduling.reactivate(id, operator);
  }
}
