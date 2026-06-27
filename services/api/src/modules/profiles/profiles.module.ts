import { Module } from '@nestjs/common';

/**
 * profiles — child profiles (DOB, allergies/medical, special needs, photo) owned by a mother.
 * Source of truth for sensitive child data (context/service_mapping.md §2).
 */
@Module({
  controllers: [],
  providers: [],
})
export class ProfilesModule {}
