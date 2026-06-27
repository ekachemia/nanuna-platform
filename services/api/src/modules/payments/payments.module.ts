import { Module } from '@nestjs/common';

/**
 * payments — wallet (tokenized card-on-file), settlement charges, refunds, processor integration.
 * Processor is DEFERRED pending /sdlc-research (context/service_mapping.md §6; CLAUDE.md Stack).
 */
@Module({
  controllers: [],
  providers: [],
})
export class PaymentsModule {}
