import { Module } from '@nestjs/common';
import { IdentityController } from './identity.controller.js';

/**
 * identity — auth + accounts for mothers and staff; roles, email verification.
 * Foundational service (context/service_mapping.md §1).
 */
@Module({
  controllers: [IdentityController],
  providers: [],
})
export class IdentityModule {}
