import { Module } from '@nestjs/common';

/**
 * scheduling — service catalog, bookings (appointment + walk-in), provider/room availability.
 * Owns when/who/where, not cost (context/service_mapping.md §3).
 */
@Module({
  controllers: [],
  providers: [],
})
export class SchedulingModule {}
