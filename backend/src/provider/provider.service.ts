import { HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Operator, ProviderTransaction, ProviderTxStatus } from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { SimConfigService } from './sim-config.service';
import { cfg } from '../common/config';
import { hmacSha256, sleep, dayStartUtc, addDays } from '../common/utils';

export interface WebhookBody {
  eventId: string;
  transactionId: string;
  paymentReference: string;
  status: 'SUCCESS' | 'FAILED';
  amount: number;
  operator: string;
  timestamp: string;
}

export function signWebhook(rawBody: string, secret = cfg.webhookSecret, ts = Math.floor(Date.now() / 1000)): string {
  return `t=${ts},v1=${hmacSha256(secret, `${ts}.${rawBody}`)}`;
}

/** Fournisseur Mobile Money SIMULÉ : aucune transaction réelle, aucun mouvement d'argent. */
@Injectable()
export class ProviderService {
  private readonly logger = new Logger(ProviderService.name);

  constructor(private readonly prisma: PrismaService, private readonly sim: SimConfigService) {}

  view(tx: ProviderTransaction) {
    return {
      txId: tx.txId,
      merchantRef: tx.merchantRef,
      operator: tx.operator,
      amount: tx.amount,
      status: tx.status,
      createdAt: tx.createdAt.toISOString(),
      settledAt: tx.settledAt?.toISOString() ?? null,
    };
  }

  async assertAvailable() {
    const c = await this.sim.get();
    if (c.api === 'UNAVAILABLE') {
      throw new HttpException({ code: 'PROVIDER_UNAVAILABLE', message: 'Service Mobile Money indisponible (simulation)' }, 503);
    }
  }

  /** Création d'une transaction (idempotente côté fournisseur sur merchantRef, comme les vrais agrégateurs). */
  async createTransaction(dto: { merchantRef: string; amount: number; operator: Operator; phone: string; callbackUrl: string }) {
    const conf = await this.sim.get();
    if (conf.api === 'UNAVAILABLE') {
      throw new HttpException({ code: 'PROVIDER_UNAVAILABLE', message: 'Service Mobile Money indisponible (simulation)' }, 503);
    }

    let tx = await this.prisma.providerTransaction.findFirst({ where: { merchantRef: dto.merchantRef }, orderBy: { createdAt: 'asc' } });
    const isNew = !tx;
    if (!tx) {
      tx = await this.prisma.providerTransaction.create({
        data: {
          txId: `MM-${randomBytes(6).toString('hex').toUpperCase()}`,
          merchantRef: dto.merchantRef,
          operator: dto.operator,
          amount: dto.amount,
          phone: dto.phone,
          callbackUrl: dto.callbackUrl,
          plannedOutcome: conf.outcome === 'SUCCESS' ? 'SUCCESS' : 'FAILED',
        },
      });
    }

    if (isNew) {
      if (conf.webhook === 'BEFORE_RESPONSE') {
        // Le webhook arrive AVANT que REN reçoive la réponse HTTP de création.
        await this.settle(tx.txId, conf);
      } else {
        const delay = conf.settleDelayMs ?? cfg.providerSettleDelayMs;
        const timer = setTimeout(() => void this.settle(tx!.txId).catch((e) => this.logger.error(e.message)), delay);
        timer.unref?.();
      }
    }

    if (conf.api === 'TIMEOUT') await sleep(Math.max(conf.apiDelayMs, cfg.providerTimeoutMs * 2));
    else if (conf.api === 'SLOW') await sleep(conf.apiDelayMs);

    return { txId: tx.txId, status: 'PENDING' as const, accepted: true };
  }

  /** Règle la transaction (SUCCESS/FAILED) de façon atomique puis notifie le marchand par webhook. */
  async settle(txId: string, confOverride?: Awaited<ReturnType<SimConfigService['get']>>, forced?: ProviderTxStatus) {
    const tx = await this.prisma.providerTransaction.findUnique({ where: { txId } });
    if (!tx) throw new NotFoundException({ code: 'TX_NOT_FOUND', message: 'Transaction inconnue' });
    const outcome = forced ?? tx.plannedOutcome;
    const upd = await this.prisma.providerTransaction.updateMany({
      where: { txId, status: 'PENDING' },
      data: { status: outcome === 'PENDING' ? 'SUCCESS' : outcome, settledAt: new Date() },
    });
    if (upd.count === 0) return this.prisma.providerTransaction.findUniqueOrThrow({ where: { txId } }); // déjà réglée
    const conf = confOverride ?? (await this.sim.get());
    const settled = await this.prisma.providerTransaction.findUniqueOrThrow({ where: { txId } });
    await this.dispatchWebhook(settled, conf.webhook, conf.webhookDelayMs);
    return settled;
  }

  private buildBody(tx: ProviderTransaction, eventId: string): WebhookBody {
    return {
      eventId,
      transactionId: tx.txId,
      paymentReference: tx.merchantRef,
      status: tx.status === 'SUCCESS' ? 'SUCCESS' : 'FAILED',
      amount: tx.amount,
      operator: tx.operator,
      timestamp: new Date().toISOString(),
    };
  }

  async dispatchWebhook(tx: ProviderTransaction, mode: string, delayMs: number) {
    if (!tx.callbackUrl || mode === 'NONE') return;
    const eventId = `evt_${tx.txId}`;
    const body = this.buildBody(tx, eventId);
    if (mode === 'DELAYED') {
      const t = setTimeout(() => void this.deliver(tx, body), delayMs);
      t.unref?.();
      return;
    }
    if (mode === 'BEFORE_RESPONSE') {
      await this.deliver(tx, body, 1); // synchrone : REN traite l'événement avant la réponse de création
      return;
    }
    await this.deliver(tx, body);
    if (mode === 'DUPLICATE') {
      const t = setTimeout(() => void this.deliver(tx, { ...body }), Math.min(delayMs, 1500)); // même eventId
      t.unref?.();
    }
  }

  /** Envoi signé HMAC avec reprises (backoff) tant que REN ne répond pas 2xx. */
  async deliver(tx: ProviderTransaction, body: WebhookBody, maxAttempts = 4): Promise<boolean> {
    if (!tx.callbackUrl) return false;
    const raw = JSON.stringify(body);
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const res = await fetch(tx.callbackUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-provider-signature': signWebhook(raw) },
          body: raw,
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        await this.prisma.providerTransaction.update({ where: { id: tx.id }, data: { webhookCount: { increment: 1 } } }).catch(() => undefined);
        if (res.ok) return true;
        if (res.status < 500 && res.status !== 429) return false; // refus définitif de REN (signature, montant, inconnu) : inutile de réessayer
      } catch (e) {
        this.logger.warn(`Webhook ${body.eventId} tentative ${attempt}/${maxAttempts}: ${(e as Error).message}`);
      }
      if (attempt < maxAttempts) await sleep(300 * 2 ** (attempt - 1));
    }
    return false;
  }

  async getByTxId(txId: string) {
    const tx = await this.prisma.providerTransaction.findUnique({ where: { txId } });
    if (!tx) throw new NotFoundException({ code: 'TX_NOT_FOUND', message: 'Transaction inconnue' });
    return tx;
  }

  async getByRef(ref: string) {
    // en cas de doublon injecté, on privilégie la transaction réussie
    const list = await this.prisma.providerTransaction.findMany({ where: { merchantRef: ref }, orderBy: { createdAt: 'asc' } });
    if (!list.length) throw new NotFoundException({ code: 'TX_NOT_FOUND', message: 'Transaction inconnue' });
    return list.find((t) => t.status === 'SUCCESS') ?? list[0];
  }

  /** Confirme manuellement (panneau de simulation). */
  confirm(txId: string) { return this.settle(txId, undefined, 'SUCCESS'); }
  reject(txId: string) { return this.settle(txId, undefined, 'FAILED'); }

  /** Rejoue le webhook d'une transaction déjà réglée (doublon : même eventId ; ou nouvel événement). */
  async replayWebhook(txId: string, opts: { times?: number; delayMs?: number; newEventId?: boolean } = {}) {
    const tx = await this.getByTxId(txId);
    if (tx.status === 'PENDING') return { sent: 0, reason: 'Transaction encore en attente : réglez-la d’abord (confirm/reject).' };
    const times = Math.min(opts.times ?? 2, 10);
    let ok = 0;
    for (let i = 0; i < times; i++) {
      if (opts.delayMs) await sleep(opts.delayMs);
      const eventId = opts.newEventId ? `evt_${tx.txId}_r${randomUUID().slice(0, 6)}` : `evt_${tx.txId}`;
      if (await this.deliver(tx, this.buildBody(tx, eventId), 2)) ok++;
    }
    return { sent: times, delivered: ok };
  }

  async statement(date?: string) {
    const start = dayStartUtc(date);
    const rows = await this.prisma.providerTransaction.findMany({
      where: { createdAt: { gte: start, lt: addDays(start, 1) } },
      orderBy: { createdAt: 'asc' },
    });
    return { date: start.toISOString().slice(0, 10), count: rows.length, transactions: rows.map((r) => this.view(r)) };
  }

  /** Résilience : règle les transactions restées PENDING (redémarrage du simulateur). */
  @Cron(CronExpression.EVERY_10_SECONDS)
  async sweep() {
    if (!cfg.jobsEnabled) return;
    const conf = await this.sim.get();
    const delay = (conf.settleDelayMs ?? cfg.providerSettleDelayMs) + 5000;
    const stuck = await this.prisma.providerTransaction.findMany({
      where: { status: 'PENDING', createdAt: { lt: new Date(Date.now() - delay) } },
      take: 50,
    });
    for (const tx of stuck) await this.settle(tx.txId).catch((e) => this.logger.error(e.message));
  }
}
