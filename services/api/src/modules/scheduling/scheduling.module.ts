import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { SchedulingController } from './scheduling.controller.js';
import { SchedulingService } from './scheduling.service.js';
import { ProvidersController } from './providers.controller.js';
import { ProvidersService } from './providers.service.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { WalkInController } from './walk-in.controller.js';
import { WalkInService } from './walk-in.service.js';
import { BookingLifecycleController } from './booking-lifecycle.controller.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { SchedulingEventPublisher } from './scheduling.events.js';

/**
 * scheduling — service catalog, bookings (appointment + walk-in), provider/room
 * availability. Owns when/who/where, not cost (context/service_mapping.md §3).
 *
 * us_service_catalog adds the treatment-catalog CRUD surface
 * (/v1/scheduling/services). us_providers_rooms adds CRUD over the two bookable
 * resources availability is computed against — /v1/scheduling/providers and
 * /v1/scheduling/rooms. us_book_appointment adds mother self-service booking
 * (/v1/scheduling/bookings) — the §M+3.1 no-double-book golden race enforced by DB
 * EXCLUDE constraints. Imports IdentityModule to reuse the §3 authz spine
 * (JwtAuthGuard, RolesGuard) — the same guards every module shares (D-3).
 */
@Module({
  imports: [IdentityModule],
  controllers: [
    SchedulingController,
    ProvidersController,
    RoomsController,
    BookingsController,
    WalkInController,
    BookingLifecycleController,
  ],
  providers: [
    SchedulingService,
    ProvidersService,
    RoomsService,
    BookingsService,
    WalkInService,
    BookingLifecycleService,
    SchedulingEventPublisher,
  ],
})
export class SchedulingModule {}
