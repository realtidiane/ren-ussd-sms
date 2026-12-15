import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { cfg } from './common/config';
import { CoreModule } from './core.module';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './auth/auth.guard';
import { AuditInterceptor } from './audit/audit.interceptor';
import { SubscribersModule } from './subscribers/subscribers.module';
import { InvoicesModule } from './invoices/invoices.module';
import { PaymentsModule } from './payments/payments.module';
import { ProviderModule } from './provider/provider.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { SmsModule } from './sms/sms.module';
import { UssdModule } from './ussd/ussd.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { LeakReportsModule } from './leak-reports/leak-reports.module';
import { SimulatorModule } from './simulator/simulator.module';
import { StatsModule } from './stats/stats.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: cfg.throttleLimit }]),
    ScheduleModule.forRoot(),
    CoreModule,
    AuthModule,
    SubscribersModule,
    InvoicesModule,
    PaymentsModule,
    ProviderModule,
    WebhooksModule,
    SmsModule,
    UssdModule,
    ReconciliationModule,
    LeakReportsModule,
    SimulatorModule,
    StatsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
