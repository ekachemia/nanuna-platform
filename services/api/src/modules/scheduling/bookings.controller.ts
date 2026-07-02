import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { BookingsService } from './bookings.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import {
  type Booking,
  CreateBookingRequest,
  type ListBookingsResponse,
} from './dto/booking.dto.js';

/**
 * scheduling — bookings HTTP surface (us_book_appointment).
 *
 * Self-service: JwtAuthGuard resolves the Principal, RolesGuard + @Roles('mother')
 * restricts these routes to a mother (§3) — an operator/nanuna is rejected with 403.
 * mother_id is derived from the session (principal.motherId), NEVER the body (AC-6);
 * the request DTO has no mother-id field. RLS on public.bookings (migration 0011) is
 * the data-layer backstop for both create and own-read.
 *
 * POST creates one appointment; the §M+3.1 no-double-book race loser gets a 409
 * slot_unavailable, decided by the DB EXCLUDE constraints (AC-2). GET returns ONLY
 * the caller's own bookings (AC-6).
 */
@Controller('v1/scheduling/bookings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('mother')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  /** AC-1/AC-2/AC-3/AC-4/AC-5. Book an appointment. 201 Created; 409 on the race. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(CreateBookingRequest)) body: CreateBookingRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<Booking> {
    return this.bookings.createBooking(body, principal);
  }

  /** AC-6. The caller's OWN bookings only (tenant-scoped by session). 200 OK. */
  @Get()
  @HttpCode(HttpStatus.OK)
  listOwn(@CurrentPrincipal() principal: Principal): Promise<ListBookingsResponse> {
    return this.bookings.listOwnBookings(principal);
  }
}
