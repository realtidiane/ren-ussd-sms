import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DiscrepancyQuery, ReconciliationService, ResolveDiscrepancyDto, RunReconciliationDto } from './reconciliation.service';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { PageQuery } from '../common/pagination';
import { PERMISSIONS } from '../auth/permissions';

@ApiTags('Rapprochement')
@ApiBearerAuth()
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly svc: ReconciliationService) {}

  @Get()
  @Permissions(PERMISSIONS.RECON_READ)
  @ApiOperation({ summary: 'Historique des rapprochements' })
  runs(@Query() q: PageQuery) {
    return this.svc.runs(q);
  }

  @Post('run')
  @HttpCode(201)
  @Permissions(PERMISSIONS.RECON_RUN)
  @ApiOperation({ summary: 'Lancer un rapprochement (date AAAA-MM-JJ optionnelle, par défaut aujourd’hui)' })
  run(@Body() dto: RunReconciliationDto, @CurrentUser() u: AuthUser) {
    return this.svc.run(dto.date, 'MANUAL', u.email);
  }

  @Get('discrepancies')
  @Permissions(PERMISSIONS.RECON_READ)
  @ApiOperation({ summary: 'Liste des écarts (filtres : statut, type, gravité, run)' })
  discrepancies(@Query() q: DiscrepancyQuery) {
    return this.svc.discrepancies(q);
  }

  @Put('discrepancies/:id')
  @Permissions(PERMISSIONS.RECON_RESOLVE)
  @ApiOperation({ summary: 'Traiter un écart (en cours / résolu / ignoré) avec commentaire' })
  resolve(@Param('id') id: string, @Body() dto: ResolveDiscrepancyDto, @CurrentUser() u: AuthUser) {
    return this.svc.resolve(id, dto, u.email);
  }

  @Get(':id')
  @Permissions(PERMISSIONS.RECON_READ)
  @ApiOperation({ summary: 'Détail d’un rapprochement et de ses écarts' })
  get(@Param('id') id: string) {
    return this.svc.getRun(id);
  }
}
