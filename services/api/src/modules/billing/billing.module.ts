import { Module } from '@nestjs/common';

/**
 * billing — the VISIT spine: visits, line items, café/retail catalog, VAT, voids.
 * The single open container every charge accrues to (context/service_mapping.md §5).
 */
@Module({
  controllers: [],
  providers: [],
})
export class BillingModule {}
