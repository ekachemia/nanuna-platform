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
import { ProvidersService } from './providers.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import { ListStatus } from './dto/service.dto.js';
import {
  CreateProviderRequest,
  type ListProvidersResponse,
  type Provider,
  UpdateProviderRequest,
} from './dto/provider.dto.js';

/**
 * scheduling — providers HTTP surface (us_providers_rooms).
 *
 * ALL routes are reception_admin/admin only: JwtAuthGuard resolves the Principal,
 * RolesGuard + @Roles('reception_admin','admin') is the AUTHORIZATION BOUNDARY
 * (§3) — a mother / nanuna is rejected with 403 and NO write (threat model). RLS
 * on public.providers (migration 0008) is the data-layer backstop. The audit actor
 * is the authenticated operator (principal.userId), never a client-supplied id
 * (§M+2).
 *
 * DELETE soft-deactivates (active = false) — never a hard delete (D-1); it does not
 * cascade-cancel future bookings (EDGE-1). Duplicate names are allowed (EDGE-3).
 *
 * NOTE: AC-4/AC-5's booking-time exclusion of an inactive provider is enforced by
 * the booking stories (us_book_appointment / us_walk_in_booking, RISK-1); this
 * story sets the `active` flag and exposes the filtered active list.
 */
@Controller('v1/scheduling/providers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('reception_admin', 'admin')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  /** AC-1 + EDGE-2/EDGE-4. Create a provider (active = true). 201 Created. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(CreateProviderRequest)) body: CreateProviderRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.create(body, operator);
  }

  /** AC-4/AC-6 list semantics. status=active (default) | inactive | all. 200 OK. */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(
    @Query('status', new ZodValidationPipe(ListStatus)) status: ListStatus,
  ): Promise<ListProvidersResponse> {
    return this.providers.list(status);
  }

  /** AC-3. Partial edit (name / category). 200 OK. */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateProviderRequest)) body: UpdateProviderRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.update(id, body, operator);
  }

  /** AC-4 + D-1. DELETE = deactivate (soft, active = false); never hard. 200 OK. */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.deactivate(id, operator);
  }

  /** AC-6. Reactivate (active = true); reappears in the bookable list. 200 OK. */
  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.reactivate(id, operator);
  }
}
