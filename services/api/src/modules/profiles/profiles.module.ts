import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { ProfilesController } from './profiles.controller.js';
import { ReceptionController } from './reception.controller.js';
import { ProfilesService } from './profiles.service.js';

/**
 * profiles — child profiles (DOB, allergies/medical, special needs, photo) owned
 * by a mother. Source of truth for sensitive child data (context/service_mapping.md §2).
 *
 * Imports IdentityModule to reuse the §3 authz spine (JwtAuthGuard, RolesGuard,
 * TenantScopeService) — the same guards every module shares (D-3/D-4).
 */
@Module({
  imports: [IdentityModule],
  controllers: [ProfilesController, ReceptionController],
  providers: [ProfilesService],
})
export class ProfilesModule {}
