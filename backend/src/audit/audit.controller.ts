import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { AuditService } from './audit.service';
import { PageQuery } from '../common/pagination';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';

class AuditQuery extends PageQuery {
  @IsOptional() @IsString() action?: string;
  @IsOptional() @IsString() result?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
}

@ApiTags('Journal des opérations')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Permissions(PERMISSIONS.AUDIT_READ)
  @ApiOperation({ summary: 'Journal des opérations (événement, utilisateur, action, date, résultat, IP)' })
  list(@Query() q: AuditQuery) {
    return this.audit.list(q);
  }
}
