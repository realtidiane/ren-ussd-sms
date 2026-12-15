import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CreateInvoiceDto, InvoiceQuery, InvoicesService } from './invoices.service';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';

@ApiTags('Factures')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly svc: InvoicesService) {}

  @Get()
  @Permissions(PERMISSIONS.INVOICES_READ)
  @ApiOperation({ summary: 'Liste filtrable des factures' })
  list(@Query() q: InvoiceQuery) {
    return this.svc.list(q);
  }

  @Get('subscriber/:subscriberNumber')
  @Permissions(PERMISSIONS.INVOICES_READ)
  @ApiOperation({ summary: 'Factures d’un abonné (par numéro REN001)' })
  bySubscriber(@Param('subscriberNumber') n: string) {
    return this.svc.bySubscriberNumber(n);
  }

  @Get(':id')
  @Permissions(PERMISSIONS.INVOICES_READ)
  @ApiOperation({ summary: 'Détail d’une facture (id ou référence) avec ses paiements' })
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Post()
  @Permissions(PERMISSIONS.SUBSCRIBERS_WRITE)
  @ApiOperation({ summary: 'Émettre une facture' })
  create(@Body() dto: CreateInvoiceDto) {
    return this.svc.create(dto);
  }

  @Patch(':id/cancel')
  @Permissions(PERMISSIONS.SUBSCRIBERS_WRITE)
  @ApiOperation({ summary: 'Annuler une facture impayée' })
  cancel(@Param('id') id: string) {
    return this.svc.cancel(id);
  }
}
