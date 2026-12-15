import { Module } from '@nestjs/common';
import { SimulatorController } from './simulator.controller';
import { PaymentsModule } from '../payments/payments.module';
import { ProviderModule } from '../provider/provider.module';

@Module({ imports: [PaymentsModule, ProviderModule], controllers: [SimulatorController] })
export class SimulatorModule {}
