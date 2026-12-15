import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SmsQuery, SmsService } from './sms.service';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';

@ApiTags('SMS')
@ApiBearerAuth()
@Controller('sms')
export class SmsController {
  constructor(private readonly svc: SmsService) {}

  @Get()
  @Permissions(PERMISSIONS.SMS_READ)
  @ApiOperation({ summary: 'Historique des notifications SMS (destinataire, contenu, date, statut, paiement)' })
  list(@Query() q: SmsQuery) {
    return this.svc.list(q);
  }

  @Get(':id')
  @Permissions(PERMISSIONS.SMS_READ)
  @ApiOperation({ summary: 'Détail d’un SMS' })
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }
}
