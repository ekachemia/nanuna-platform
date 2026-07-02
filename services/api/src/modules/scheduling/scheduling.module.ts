import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { SchedulingController } from './scheduling.controller.js';
import { SchedulingService } from './scheduling.service.js';
import { ProvidersController } from './providers.controller.js';
import { ProvidersService } from './providers.service.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';

/**
 * scheduling — service catalog, bookings (appointment + walk-in), provider/room
 * availability. Owns when/who/where, not cost (context/service_mapping.md §3).
 *
 * us_service_catalog adds the treatment-catalog CRUD surface
 * (/v1/scheduling/services). us_providers_rooms adds CRUD over the two bookable
 * resources availability is computed against — /v1/scheduling/providers and
 * /v1/scheduling/rooms. Imports IdentityModule to reuse the §3 authz spine
 * (JwtAuthGuard, RolesGuard) — the same guards every module shares (D-3).
 */
@Module({
  imports: [IdentityModule],
  controllers: [SchedulingController, ProvidersController, RoomsController],
  providers: [SchedulingService, ProvidersService, RoomsService],
})
export class SchedulingModule {}
