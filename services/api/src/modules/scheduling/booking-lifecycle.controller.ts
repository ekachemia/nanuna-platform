import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import { type Booking } from './dto/booking.dto.js';
import {
  type CancelBookingResponse,
  type NoShowResponse,
  RescheduleRequest,
  type ReverseNoShowResponse,
} from './dto/booking-lifecycle.dto.js';

/**
 * scheduling — booking lifecycle HTTP surface (us_cancel_reschedule).
 *
 * cancel + reschedule are open to the owning mother OR an operator (reception_admin/admin)
 * — @Roles here lists all three; the SERVICE enforces the finer ownership rule (a mother
 * only on her own booking, AC-6). no-show + reverse-no-show are OPERATOR-ONLY (AC-3,
 * EDGE-5) and carry their own @Roles at the method level.
 *
 * JwtAuthGuard resolves the Principal; RolesGuard enforces @Roles. The booking id is a
 * path param (validated UUID); mother_id is NEVER in the body — ownership is session-derived
 * (§3, AC-6). The §M+3.1 reschedule race loser gets a 409 slot_unavailable from the DB
 * EXCLUDE constraints (AC-4, EDGE-1).
 */
@Controller('v1/scheduling/bookings')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BookingLifecycleController {
  constructor(private readonly lifecycle: BookingLifecycleService) {}

  /** AC-1/AC-2, EDGE-2/EDGE-3/EDGE-4. Cancel a booking. 200 OK (idempotent). */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles('mother', 'reception_admin', 'admin')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<CancelBookingResponse> {
    return this.lifecycle.cancelBooking(id, principal);
  }

  /** AC-4/AC-5, EDGE-1/EDGE-4. Reschedule. 200 OK; 409 on the §M+3.1 race. */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @Roles('mother', 'reception_admin', 'admin')
  reschedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(RescheduleRequest)) body: RescheduleRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<Booking> {
    return this.lifecycle.rescheduleBooking(id, body, principal);
  }

  /** AC-3. Mark a passed booking no_show + record the fee. Operator-only. 200 OK. */
  @Post(':id/no-show')
  @HttpCode(HttpStatus.OK)
  @Roles('reception_admin', 'admin')
  noShow(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<NoShowResponse> {
    return this.lifecycle.markNoShow(id, principal);
  }

  /** EDGE-5. Reverse a no_show back to booked + clear the fee. Operator-only. 200 OK. */
  @Post(':id/reverse-no-show')
  @HttpCode(HttpStatus.OK)
  @Roles('reception_admin', 'admin')
  reverseNoShow(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ReverseNoShowResponse> {
    return this.lifecycle.reverseNoShow(id, principal);
  }
}
