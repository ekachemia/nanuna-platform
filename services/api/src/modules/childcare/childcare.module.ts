import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { ChildcareController } from './childcare.controller.js';
import { ChildcareService } from './childcare.service.js';
import { ChildcareEventPublisher } from './childcare.events.js';
import { ChildcareReleaseController } from './childcare-release.controller.js';
import { ChildcareReleaseService } from './childcare-release.service.js';

/**
 * childcare — custody records (check-in/out), Nanuna assignment + ratio cap,
 * childcare metering. The safety chain of custody (context/service_mapping.md §4).
 *
 * us_child_checkin_assign adds the check-in surface (POST /v1/childcare/checkin):
 * opens the custody_records row that is both the chain of custody and the meter,
 * auto-assigns a Nanuna under the DB-enforced ratio cap (§M+3.6) and guarantees
 * one in_care record per child (§M+3.3). Imports IdentityModule to reuse the §3
 * authz spine (JwtAuthGuard, RolesGuard), the same guards every module shares.
 */
@Module({
  imports: [IdentityModule],
  controllers: [ChildcareController, ChildcareReleaseController],
  providers: [ChildcareService, ChildcareReleaseService, ChildcareEventPublisher],
})
export class ChildcareModule {}
