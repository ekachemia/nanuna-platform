import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';
import { BillingEventPublisher } from './billing.events.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { LineItemsController } from './line-items.controller.js';
import { LineItemsService } from './line-items.service.js';
import { VoidLineItemController } from './void-line-item.controller.js';
import { CloseVisitController } from './close-visit.controller.js';
import { CloseVisitService } from './close-visit.service.js';

/**
 * billing — the VISIT spine: visits, line items, café/retail catalog, VAT, voids.
 * The single open container every charge accrues to (context/service_mapping.md §5).
 *
 * us_open_visit adds the open-visit surface (POST /v1/billing/visits) — the birth
 * of the spine, race-safe via the DB partial-unique index (§M+3.2). Imports
 * IdentityModule to reuse the §3 authz spine (JwtAuthGuard, RolesGuard), the same
 * guards every module shares.
 */
@Module({
  imports: [IdentityModule],
  controllers: [
    BillingController,
    CatalogController,
    LineItemsController,
    VoidLineItemController,
    CloseVisitController,
  ],
  providers: [
    BillingService,
    BillingEventPublisher,
    CatalogService,
    LineItemsService,
    CloseVisitService,
  ],
  // us_childcare_metering: childcare consumes LineItemsService to post the
  // childcare LINE_ITEM (billing owns LINE_ITEMS; childcare is the producer, D-3).
  exports: [LineItemsService],
})
export class BillingModule {}
