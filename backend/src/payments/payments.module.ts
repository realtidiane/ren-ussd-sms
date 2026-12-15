import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { ProviderModule } from '../provider/provider.module';
import { SmsModule } from '../sms/sms.module';

@Module({
  imports: [ProviderModule, SmsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
