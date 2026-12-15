import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { StatsService } from './stats.service';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';

class DaysQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(90) days?: number;
}
class CollectionsQuery {
  @IsOptional() @IsIn(['day', 'week', 'month']) granularity?: 'day' | 'week' | 'month';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) periods?: number;
}

@ApiTags('Statistiques')
@ApiBearerAuth()
@Permissions(PERMISSIONS.DASHBOARD_READ)
@Controller('stats')
export class StatsController {
  constructor(private readonly svc: StatsService) {}

  @Get('overview') @ApiOperation({ summary: 'Indicateurs du tableau de bord (depuis la base)' })
  overview() { return this.svc.overview(); }

  @Get('payments-evolution') @ApiOperation({ summary: 'Évolution quotidienne des paiements' })
  evolution(@Query() q: DaysQuery) { return this.svc.paymentsEvolution(q.days ?? 14); }

  @Get('operators') @ApiOperation({ summary: 'Répartition des paiements par opérateur' })
  operators() { return this.svc.byOperator(); }

  @Get('invoices-status') @ApiOperation({ summary: 'Répartition des factures par statut' })
  invoices() { return this.svc.invoicesByStatus(); }

  @Get('collections') @ApiOperation({ summary: 'Encaissements par période (jour/semaine/mois)' })
  collections(@Query() q: CollectionsQuery) { return this.svc.collections(q.granularity ?? 'day', q.periods ?? 14); }
}
