import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { SchedulingController } from './scheduling.controller.js';
import { SchedulingService } from './scheduling.service.js';

/**
 * scheduling — service catalog, bookings (appointment + walk-in), provider/room
 * availability. Owns when/who/where, not cost (context/service_mapping.md §3).
 *
 * us_service_catalog adds the treatment-catalog CRUD surface
 * (/v1/scheduling/services). Imports IdentityModule to reuse the §3 authz spine
 * (JwtAuthGuard, RolesGuard) — the same guards every module shares (D-3).
 */
@Module({
  imports: [IdentityModule],
  controllers: [SchedulingController],
  providers: [SchedulingService],
})
export class SchedulingModule {}
