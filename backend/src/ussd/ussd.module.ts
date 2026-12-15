import { Module } from '@nestjs/common';
import { UssdController, UssdAccessGuard } from './ussd.controller';
import { UssdService } from './ussd.service';
import { UssdSessionStore } from './ussd-session.store';
import { PaymentsModule } from '../payments/payments.module';
import { LeakReportsModule } from '../leak-reports/leak-reports.module';

@Module({
  imports: [PaymentsModule, LeakReportsModule],
  controllers: [UssdController],
  providers: [UssdService, UssdSessionStore, UssdAccessGuard],
  exports: [UssdService],
})
export class UssdModule {}
