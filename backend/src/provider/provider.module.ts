import { Module } from '@nestjs/common';
import { ProviderClient } from './provider.client';
import { ProviderController, ProviderKeyGuard } from './provider.controller';
import { ProviderService } from './provider.service';
import { SimConfigService } from './sim-config.service';

@Module({
  controllers: [ProviderController],
  providers: [ProviderService, ProviderClient, SimConfigService, ProviderKeyGuard],
  exports: [ProviderService, ProviderClient, SimConfigService],
})
export class ProviderModule {}
