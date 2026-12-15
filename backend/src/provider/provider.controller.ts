import { Body, CanActivate, Controller, ExecutionContext, Get, Injectable, Param, Post, Query, UseGuards, UnauthorizedException } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Operator } from '@prisma/client';
import { IsEnum, IsInt, IsString, IsUrl, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ProviderService } from './provider.service';
import { Public } from '../common/decorators';
import { cfg } from '../common/config';
import { safeEqual } from '../common/utils';

@Injectable()
export class ProviderKeyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const key = ctx.switchToHttp().getRequest().headers['x-provider-key'];
    if (typeof key !== 'string' || !safeEqual(key, cfg.providerApiKey)) {
      throw new UnauthorizedException({ code: 'BAD_PROVIDER_KEY', message: 'Clé API fournisseur invalide' });
    }
    return true;
  }
}

class CreateTxDto {
  @IsString() merchantRef!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(10_000_000) amount!: number;
  @IsEnum(Operator) operator!: Operator;
  @IsString() phone!: string;
  @IsUrl({ require_tld: false }) callbackUrl!: string;
}

/** API du fournisseur Mobile Money SIMULÉ (service tiers fictif). */
@ApiTags('Fournisseur Mobile Money (simulé)')
@ApiHeader({ name: 'x-provider-key', required: true })
@Public()
@SkipThrottle()
@UseGuards(ProviderKeyGuard)
@Controller('provider')
export class ProviderController {
  constructor(private readonly svc: ProviderService) {}

  @Post('transactions')
  @ApiOperation({ summary: 'Créer une transaction (statut initial PENDING ; le résultat arrive par webhook)' })
  create(@Body() dto: CreateTxDto) {
    return this.svc.createTransaction(dto);
  }

  @Get('transactions/by-ref/:ref')
  @ApiOperation({ summary: 'Statut par référence marchand' })
  async byRef(@Param('ref') ref: string) {
    await this.svc.assertAvailable();
    return this.svc.view(await this.svc.getByRef(ref));
  }

  @Get('transactions/:txId')
  @ApiOperation({ summary: 'Récupérer le statut d’une transaction' })
  async get(@Param('txId') txId: string) {
    await this.svc.assertAvailable();
    return this.svc.view(await this.svc.getByTxId(txId));
  }

  @Post('transactions/:txId/confirm')
  @ApiOperation({ summary: 'Confirmer une transaction (SUCCESS) + webhook' })
  async confirm(@Param('txId') txId: string) {
    return this.svc.view(await this.svc.confirm(txId));
  }

  @Post('transactions/:txId/reject')
  @ApiOperation({ summary: 'Rejeter une transaction (FAILED) + webhook' })
  async reject(@Param('txId') txId: string) {
    return this.svc.view(await this.svc.reject(txId));
  }

  @Get('statement')
  @ApiOperation({ summary: 'Relevé du fournisseur pour un jour (AAAA-MM-JJ) — base du rapprochement' })
  async statement(@Query('date') date?: string) {
    await this.svc.assertAvailable();
    return this.svc.statement(date);
  }
}
