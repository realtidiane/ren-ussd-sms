import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CreateSubscriberDto, SubscribersService, SubscriberQuery, UpdateSubscriberDto } from './subscribers.service';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';

@ApiTags('Abonnés')
@ApiBearerAuth()
@Controller('subscribers')
export class SubscribersController {
  constructor(private readonly svc: SubscribersService) {}

  @Get()
  @Permissions(PERMISSIONS.SUBSCRIBERS_READ)
  @ApiOperation({ summary: 'Liste/recherche (nom, téléphone, numéro d’abonné)' })
  list(@Query() q: SubscriberQuery) {
    return this.svc.list(q);
  }

  @Get(':id')
  @Permissions(PERMISSIONS.SUBSCRIBERS_READ)
  @ApiOperation({ summary: 'Fiche détaillée (id ou numéro) avec factures et paiements' })
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Post()
  @Permissions(PERMISSIONS.SUBSCRIBERS_WRITE)
  @ApiOperation({ summary: 'Créer un abonné' })
  create(@Body() dto: CreateSubscriberDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @Permissions(PERMISSIONS.SUBSCRIBERS_WRITE)
  @ApiOperation({ summary: 'Modifier un abonné' })
  update(@Param('id') id: string, @Body() dto: UpdateSubscriberDto) {
    return this.svc.update(id, dto);
  }
}
