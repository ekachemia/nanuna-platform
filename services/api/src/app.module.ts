import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health.controller.js';
import { DbModule } from './db/db.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { ProfilesModule } from './modules/profiles/profiles.module.js';
import { SchedulingModule } from './modules/scheduling/scheduling.module.js';
import { ChildcareModule } from './modules/childcare/childcare.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DbModule,
    // One module per service (context/service_mapping.md):
    IdentityModule,
    ProfilesModule,
    SchedulingModule,
    ChildcareModule,
    BillingModule,
    PaymentsModule,
    NotificationsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
