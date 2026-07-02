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
import { effectiveListStatus } from './list-status.js';

/**
 * scheduling — providers HTTP surface (us_providers_rooms).
 *
 * WRITES (create / edit / (de)activate / reactivate) are reception_admin/admin
 * ONLY: JwtAuthGuard resolves the Principal, and a per-method
 * @Roles('reception_admin','admin') is the AUTHORIZATION BOUNDARY (§3) — a mother
 * / nanuna is rejected with 403 and NO write (threat model). RLS on
 * public.providers (migration 0008) is the data-layer backstop. The audit actor is
 * the authenticated operator (principal.userId), never a client-supplied id (§M+2).
 *
 * READS (GET list) are the BOOKING-FORM SOURCE (us_book_appointment DEP-1): an
 * authenticated `mother` may read the provider list (the slot picker needs it), so
 * the class-level @Roles admits mother alongside operators. A mother is scoped to
 * the ACTIVE (bookable) set only (effectiveListStatus) — she can never widen to
 * inactive/all via ?status=. RLS already permits an authenticated read
 * (providers-rooms-rls.test.ts); this relaxes only the controller GET guard.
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
@Roles('mother', 'reception_admin', 'admin')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  /** AC-1 + EDGE-2/EDGE-4. Create a provider (active = true). 201 Created. Operator-only. */
  @Post()
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(CreateProviderRequest)) body: CreateProviderRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.create(body, operator);
  }

  /**
   * List semantics. status=active (default) | inactive | all. 200 OK. The
   * booking-form source: a mother may read but is forced to the ACTIVE set;
   * operators keep inactive/all for management.
   */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(
    @Query('status', new ZodValidationPipe(ListStatus)) status: ListStatus,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ListProvidersResponse> {
    return this.providers.list(effectiveListStatus(status, principal));
  }

  /** AC-3. Partial edit (name / category). 200 OK. Operator-only. */
  @Patch(':id')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateProviderRequest)) body: UpdateProviderRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.update(id, body, operator);
  }

  /** AC-4 + D-1. DELETE = deactivate (soft, active = false); never hard. 200 OK. Operator-only. */
  @Delete(':id')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.deactivate(id, operator);
  }

  /** AC-6. Reactivate (active = true); reappears in the bookable list. 200 OK. Operator-only. */
  @Post(':id/activate')
  @Roles('reception_admin', 'admin')
  @HttpCode(HttpStatus.OK)
  reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<Provider> {
    return this.providers.reactivate(id, operator);
  }
}
