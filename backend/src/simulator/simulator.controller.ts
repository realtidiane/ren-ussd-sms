import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Operator } from '@prisma/client';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../common/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { ProviderService } from '../provider/provider.service';
import { SimConfig, SimConfigService } from '../provider/sim-config.service';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';
import { normalizePhone } from '../common/utils';

export const PRESETS: Record<string, Partial<SimConfig>> = {
  NORMAL: { outcome: 'SUCCESS', api: 'NORMAL', webhook: 'NORMAL' },
  SUCCESS: { outcome: 'SUCCESS', api: 'NORMAL', webhook: 'NORMAL' },
  FAILURE: { outcome: 'FAILURE', api: 'NORMAL', webhook: 'NORMAL' },
  TIMEOUT: { outcome: 'SUCCESS', api: 'TIMEOUT', webhook: 'NORMAL' },
  UNAVAILABLE: { outcome: 'SUCCESS', api: 'UNAVAILABLE', webhook: 'NORMAL' },
  SLOW: { outcome: 'SUCCESS', api: 'SLOW', webhook: 'NORMAL' },
  WEBHOOK_DUPLICATE: { outcome: 'SUCCESS', api: 'NORMAL', webhook: 'DUPLICATE' },
  WEBHOOK_DELAYED: { outcome: 'SUCCESS', api: 'NORMAL', webhook: 'DELAYED' },
  WEBHOOK_BEFORE_RESPONSE: { outcome: 'SUCCESS', api: 'NORMAL', webhook: 'BEFORE_RESPONSE' },
  WEBHOOK_LOST: { outcome: 'SUCCESS', api: 'NORMAL', webhook: 'NONE' },
};

class FailureModeDto {
  @IsOptional() @IsIn(Object.keys(PRESETS)) preset?: string;
  @IsOptional() @IsIn(['SUCCESS', 'FAILURE']) outcome?: 'SUCCESS' | 'FAILURE';
  @IsOptional() @IsIn(['NORMAL', 'TIMEOUT', 'UNAVAILABLE', 'SLOW']) api?: SimConfig['api'];
  @IsOptional() @IsIn(['NORMAL', 'DELAYED', 'DUPLICATE', 'BEFORE_RESPONSE', 'NONE']) webhook?: SimConfig['webhook'];
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(60_000) apiDelayMs?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(60_000) webhookDelayMs?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(60_000) settleDelayMs?: number;
  @IsOptional() @IsBoolean() reset?: boolean;
}

class SimPaymentDto {
  @IsString() subscriberNumber!: string;
  @IsEnum(Operator) operator!: Operator;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsIn(Object.keys(PRESETS)) scenario?: string;
  /** Envoie N requêtes identiques en parallèle avec la même clé d'idempotence (démonstration). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) repeat?: number;
  @IsOptional() @IsString() idempotencyKey?: string;
}

class SimWebhookDto {
  @IsOptional() @IsString() txId?: string;
  @IsOptional() @IsString() paymentReference?: string;
  @IsIn(['CONFIRM', 'REJECT', 'REPLAY']) action!: 'CONFIRM' | 'REJECT' | 'REPLAY';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) times?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(30_000) delayMs?: number;
  @IsOptional() @IsBoolean() newEventId?: boolean;
}

@ApiTags('Simulateur')
@ApiBearerAuth()
@Controller('simulator')
export class SimulatorController {
  constructor(
    private readonly sim: SimConfigService,
    private readonly provider: ProviderService,
    private readonly payments: PaymentsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('config')
  @Permissions(PERMISSIONS.SIMULATOR_USE)
  @ApiOperation({ summary: 'Mode de simulation actif du fournisseur Mobile Money' })
  async config() {
    return { config: await this.sim.get(), presets: Object.keys(PRESETS) };
  }

  @Post('failure-mode')
  @HttpCode(200)
  @Permissions(PERMISSIONS.SIMULATOR_CONTROL)
  @ApiOperation({ summary: 'Définir/réinitialiser le comportement du fournisseur (échec, timeout, indisponibilité, webhooks…)' })
  async failureMode(@Body() dto: FailureModeDto) {
    if (dto.reset) return { config: await this.sim.reset() };
    const { preset, reset, ...custom } = dto;
    const patch = { ...(preset ? PRESETS[preset] : {}), ...Object.fromEntries(Object.entries(custom).filter(([, v]) => v !== undefined)) };
    if (!Object.keys(patch).length) throw new BadRequestException({ code: 'EMPTY_PATCH', message: 'Aucun paramètre fourni' });
    return { config: await this.sim.set(patch) };
  }

  @Post('payment')
  @HttpCode(200)
  @Permissions(PERMISSIONS.SIMULATOR_CONTROL)
  @ApiOperation({ summary: 'Déclencher un paiement simulé sur la prochaine facture d’un abonné, selon un scénario' })
  async payment(@Body() dto: SimPaymentDto) {
    const sub = await this.prisma.subscriber.findUnique({ where: { number: dto.subscriberNumber.toUpperCase() } });
    if (!sub) throw new NotFoundException({ code: 'SUBSCRIBER_NOT_FOUND', message: 'Abonné introuvable' });
    if (dto.scenario) await this.sim.set(PRESETS[dto.scenario], 60); // le scénario expire seul après 60 s
    const key = dto.idempotencyKey ?? (await this.payments.generateIdempotencyKey());
    const call = () =>
      this.payments
        .initiate({ subscriberNumber: sub.number, operator: dto.operator, phone: normalizePhone(dto.phone ?? sub.phone), idempotencyKey: key, source: 'ADMIN' })
        .then((r) => ({ ok: true as const, replayed: r.replayed, payment: r.payment }))
        .catch((e) => ({ ok: false as const, error: e?.response ?? { message: String(e?.message ?? e) } }));
    const results = await Promise.all(Array.from({ length: dto.repeat ?? 1 }, call));
    const ids = new Set(results.filter((r) => r.ok).map((r) => (r as any).payment.id));
    return { idempotencyKey: key, requests: results.length, distinctPayments: ids.size, results };
  }

  @Post('webhook')
  @HttpCode(200)
  @Permissions(PERMISSIONS.SIMULATOR_CONTROL)
  @ApiOperation({ summary: 'Forcer l’envoi d’un webhook : confirmer, rejeter ou rejouer (doublon)' })
  async webhook(@Body() dto: SimWebhookDto) {
    let txId = dto.txId;
    if (!txId && dto.paymentReference) txId = (await this.provider.getByRef(dto.paymentReference)).txId;
    if (!txId) throw new BadRequestException({ code: 'MISSING_TX', message: 'txId ou paymentReference requis' });
    if (dto.action === 'CONFIRM') return this.provider.view(await this.provider.confirm(txId));
    if (dto.action === 'REJECT') return this.provider.view(await this.provider.reject(txId));
    return this.provider.replayWebhook(txId, { times: dto.times ?? 2, delayMs: dto.delayMs, newEventId: dto.newEventId });
  }

  @Get('transactions')
  @Permissions(PERMISSIONS.SIMULATOR_USE)
  @ApiOperation({ summary: 'Dernières transactions du fournisseur simulé' })
  async transactions() {
    const rows = await this.prisma.providerTransaction.findMany({ orderBy: { createdAt: 'desc' }, take: 25 });
    return rows.map((r) => ({ ...this.provider.view(r), webhookCount: r.webhookCount }));
  }
}
