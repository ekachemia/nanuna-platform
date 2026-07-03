import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { WalkInService } from './walk-in.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import { type Booking, CreateWalkInRequest } from './dto/walk-in.dto.js';

/**
 * scheduling — reception walk-in HTTP surface (us_walk_in_booking).
 *
 * Operator-driven: JwtAuthGuard resolves the Principal, RolesGuard + @Roles restricts
 * this route to reception_admin (and admin as the elevated superset) (§3) — a mother
 * or nanuna is rejected 403. Unlike the self-service /bookings surface, mother_id here
 * is a VALIDATED body field: reception books FOR a chosen mother, so the row belongs to
 * her, while the OPERATOR is the audit actor (D-3). The service validates motherId is a
 * role='mother' user before the insert; it is never trusted raw.
 *
 * POST creates one walk-in at type='walk_in', status='in_progress'; the §M+3.1
 * no-double-book race loser gets a 409 slot_unavailable decided by the SAME DB EXCLUDE
 * constraints as appointments — walk-ins and appointments share one constraint space
 * (EDGE-1, AC-2).
 */
@Controller('v1/scheduling/bookings/walk-in')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('reception_admin', 'admin')
export class WalkInController {
  constructor(private readonly walkIn: WalkInService) {}

  /** AC-1/AC-2/AC-3/AC-4/AC-5. Create a walk-in. 201 Created; 409 on the race. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(CreateWalkInRequest)) body: CreateWalkInRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<Booking> {
    return this.walkIn.createWalkIn(body, principal);
  }
}
