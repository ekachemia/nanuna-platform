import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { BillingModule } from '../billing/billing.module.js';
import { ChildcareController } from './childcare.controller.js';
import { ChildcareService } from './childcare.service.js';
import { ChildcareEventPublisher } from './childcare.events.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { ChildcareReleaseController } from './childcare-release.controller.js';
import { ChildcareReleaseService } from './childcare-release.service.js';
import { ChildcareMeteringService } from './childcare-metering.service.js';

/**
 * childcare — custody records (check-in/out), Nanuna assignment + ratio cap,
 * childcare metering. The safety chain of custody (context/service_mapping.md §4).
 *
 * us_child_checkin_assign adds the check-in surface (POST /v1/childcare/checkin):
 * opens the custody_records row that is both the chain of custody and the meter,
 * auto-assigns a Nanuna under the DB-enforced ratio cap (§M+3.6) and guarantees
 * one in_care record per child (§M+3.3). Imports IdentityModule to reuse the §3
 * authz spine (JwtAuthGuard, RolesGuard), the same guards every module shares.
 *
 * us_nanuna_dashboard adds the caregiver dashboard read surface (GET
 * /v1/childcare/dashboard[/child/:childId[/activity]] + POST /v1/childcare/activity):
 * strictly assignment-scoped reads over custody_records + a simple care-activity
 * feed (custody_activity), nanuna-only, session-derived scope (IDOR-proof), no
 * billing access (AC-5).
 */
@Module({
  // BillingModule (us_childcare_metering): exposes LineItemsService so metering
  // can post the childcare LINE_ITEM (billing owns LINE_ITEMS; childcare produces
  // it via the released event, D-3 / Flow 2).
  imports: [IdentityModule, BillingModule],
  controllers: [ChildcareController, DashboardController, ChildcareReleaseController],
  providers: [
    ChildcareService,
    ChildcareEventPublisher,
    DashboardService,
    ChildcareReleaseService,
    ChildcareMeteringService,
  ],
})
export class ChildcareModule {}
