import { Body, Controller, Get, Headers, Param, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Operator } from '@prisma/client';
import { IsEnum, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Response } from 'express';
import { PaymentListQuery, PaymentsService } from './payments.service';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';
import { normalizePhone } from '../common/utils';

class CreatePaymentDto {
  @IsOptional() @IsString() invoiceId?: string;
  @IsOptional() @IsString() subscriberNumber?: string;
  @IsEnum(Operator) operator!: Operator;
  @IsString() @MaxLength(20) phone!: string;
  @IsOptional() @Matches(/^[A-Za-z0-9._:-]{8,80}$/, { message: 'Clé d’idempotence : 8 à 80 caractères alphanumériques' }) idempotencyKey?: string;
}

@ApiTags('Paiements')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly svc: PaymentsService) {}

  @Get()
  @Permissions(PERMISSIONS.PAYMENTS_READ)
  @ApiOperation({ summary: 'Liste des transactions' })
  list(@Query() q: PaymentListQuery) {
    return this.svc.list(q);
  }

  @Post()
  @Permissions(PERMISSIONS.PAYMENTS_CREATE)
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'Rejouer la même clé ne crée jamais un second paiement' })
  @ApiOperation({ summary: 'Initier un paiement (idempotent). 201 = créé, 200 = rejeu de la même clé' })
  async create(@Body() dto: CreatePaymentDto, @Headers('idempotency-key') headerKey: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { payment, replayed } = await this.svc.initiate({
      invoiceId: dto.invoiceId,
      subscriberNumber: dto.subscriberNumber,
      operator: dto.operator,
      phone: normalizePhone(dto.phone),
      idempotencyKey: headerKey ?? dto.idempotencyKey,
      source: 'API',
    });
    res.status(replayed ? 200 : 201);
    return { ...payment, replayed };
  }

  @Get(':id')
  @Permissions(PERMISSIONS.PAYMENTS_READ)
  @ApiOperation({ summary: 'Détail d’une transaction (événements, SMS, transaction fournisseur)' })
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Get(':id/status')
  @Permissions(PERMISSIONS.PAYMENTS_READ)
  @ApiOperation({ summary: 'Statut courant (revérifié auprès du fournisseur si en attente)' })
  status(@Param('id') id: string) {
    return this.svc.status(id);
  }
}
