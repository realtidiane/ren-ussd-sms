import { Global, Module } from '@nestjs/common';
import { PrismaService } from './common/prisma.service';
import { RedisService } from './common/redis.service';
import { AuditService } from './audit/audit.service';
import { AuditController } from './audit/audit.controller';

@Global()
@Module({
  controllers: [AuditController],
  providers: [PrismaService, RedisService, AuditService],
  exports: [PrismaService, RedisService, AuditService],
})
export class CoreModule {}
