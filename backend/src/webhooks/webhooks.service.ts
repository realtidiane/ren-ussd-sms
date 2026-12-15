import { BadRequestException, HttpException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PaymentStatus } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { ProviderClient } from '../provider/provider.client';
import { AuditService } from '../audit/audit.service';
import { cfg } from '../common/config';
import { hmacSha256, safeEqualHex } from '../common/utils';

export interface WebhookPayload {
  eventId: string;
  transactionId: string;
  paymentReference: string;
  status: 'SUCCESS' | 'FAILED' | 'PENDING';
  amount: number;
  operator?: string;
  timestamp: string;
}

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly provider: ProviderClient,
    private readonly audit: AuditService,
  ) {}

  /** 1. Vérification de la signature HMAC (+ fenêtre anti-rejeu). */
  verifySignature(raw: Buffer | string, header: string | undefined): void {
    const bad = () => new UnauthorizedException({ code: 'BAD_SIGNATURE', message: 'Signature du webhook invalide' });
    if (!header) throw bad();
    const parts = Object.fromEntries(header.split(',').map((kv) => kv.trim().split('=') as [string, string]));
    const ts = Number(parts.t);
    if (!parts.v1 || !Number.isFinite(ts)) throw bad();
    if (Math.abs(Date.now() / 1000 - ts) > cfg.webhookToleranceSeconds) {
      throw new UnauthorizedException({ code: 'STALE_SIGNATURE', message: 'Horodatage de signature hors tolérance' });
    }
    const expected = hmacSha256(cfg.webhookSecret, `${ts}.${raw.toString()}`);
    if (!safeEqualHex(expected, parts.v1)) throw bad();
  }

  private parse(raw: Buffer): WebhookPayload {
    let body: any;
    try {
      body = JSON.parse(raw.toString());
    } catch {
      throw new BadRequestException({ code: 'BAD_JSON', message: 'Corps JSON invalide' });
    }
    const ok =
      typeof body?.eventId === 'string' && body.eventId.length <= 120 &&
      typeof body?.transactionId === 'string' &&
      typeof body?.paymentReference === 'string' &&
      ['SUCCESS', 'FAILED', 'PENDING'].includes(body?.status) &&
      Number.isInteger(body?.amount) && body.amount > 0 &&
      typeof body?.timestamp === 'string';
    if (!ok) throw new BadRequestException({ code: 'BAD_PAYLOAD', message: 'Webhook mal formé' });
    return body as WebhookPayload;
  }

  async handle(raw: Buffer, signature: string | undefined, ip?: string) {
    try {
      this.verifySignature(raw, signature);
    } catch (e) {
      await this.audit.log({ action: 'WEBHOOK_REJECTED', entity: 'Webhook', result: 'FAILURE', ip, details: { reason: (e as HttpException).message } });
      throw e;
    }
    const evt = this.parse(raw);

    // 2. La transaction existe-t-elle ?
    const payment =
      (await this.prisma.payment.findUnique({ where: { reference: evt.paymentReference } })) ??
      (await this.prisma.payment.findUnique({ where: { providerTxId: evt.transactionId } }));
    if (!payment) {
      await this.prisma.paymentEvent.createMany({
        data: [{ providerEventId: evt.eventId, type: 'WEBHOOK', toStatus: null, source: 'WEBHOOK', outcome: 'UNKNOWN_PAYMENT', payload: evt as any }],
        skipDuplicates: true,
      });
      await this.audit.log({ action: 'WEBHOOK_UNKNOWN_PAYMENT', entity: 'Webhook', entityId: evt.eventId, result: 'FAILURE', ip, details: { ref: evt.paymentReference } });
      throw new NotFoundException({ code: 'UNKNOWN_TRANSACTION', message: 'Paiement inconnu' });
    }

    // 4. Cohérence du montant
    if (evt.amount !== payment.amount) {
      await this.prisma.paymentEvent.createMany({
        data: [{ paymentId: payment.id, providerEventId: evt.eventId, type: 'WEBHOOK', source: 'WEBHOOK', outcome: 'AMOUNT_MISMATCH', payload: evt as any }],
        skipDuplicates: true,
      });
      await this.audit.log({ action: 'WEBHOOK_AMOUNT_MISMATCH', entity: 'Payment', entityId: payment.id, result: 'FAILURE', ip, details: { expected: payment.amount, received: evt.amount } });
      throw new HttpException({ code: 'AMOUNT_MISMATCH', message: 'Montant incohérent avec le paiement' }, 422);
    }

    // Statut intermédiaire : sans effet
    if (evt.status === 'PENDING') {
      await this.prisma.paymentEvent.createMany({
        data: [{ paymentId: payment.id, providerEventId: evt.eventId, type: 'WEBHOOK', source: 'WEBHOOK', outcome: 'IGNORED_PENDING', payload: evt as any }],
        skipDuplicates: true,
      });
      return { received: true, duplicate: false, outcome: 'IGNORED_PENDING', status: payment.status };
    }

    const target: PaymentStatus = evt.status;

    // Incertitude : l'identifiant de transaction ne correspond pas à celui connu -> on interroge le fournisseur.
    if (payment.providerTxId && payment.providerTxId !== evt.transactionId) {
      await this.prisma.paymentEvent.createMany({
        data: [{ paymentId: payment.id, providerEventId: evt.eventId, type: 'WEBHOOK', source: 'WEBHOOK', outcome: 'TX_ID_MISMATCH_VERIFIED', payload: evt as any }],
        skipDuplicates: true,
      });
      const verified = await this.payments.verifyAndApply(payment.id, 'WEBHOOK_VERIFY');
      return { received: true, duplicate: false, outcome: 'VERIFIED_WITH_PROVIDER', status: verified.status };
    }

    // Webhook tardif : succès annoncé alors que REN a déjà conclu à l'échec/expiration -> confirmation auprès du fournisseur.
    if (target === 'SUCCESS' && (payment.status === 'EXPIRED' || payment.status === 'FAILED')) {
      let confirmed = false;
      try {
        const view = await this.provider.getByRef(payment.reference);
        confirmed = !!view && view.status === 'SUCCESS' && view.amount === payment.amount;
      } catch {
        confirmed = false;
      }
      if (!confirmed) {
        await this.prisma.paymentEvent.createMany({
          data: [{ paymentId: payment.id, providerEventId: evt.eventId, type: 'WEBHOOK', toStatus: 'SUCCESS', fromStatus: payment.status, source: 'WEBHOOK', outcome: 'LATE_UNCONFIRMED', payload: evt as any }],
          skipDuplicates: true,
        });
        return { received: true, duplicate: false, outcome: 'LATE_UNCONFIRMED', status: payment.status };
      }
    }

    // Webhook arrivé avant le passage à PENDING (cas limite) : on respecte la machine à états.
    if (payment.status === 'CREATED') {
      await this.payments.transition(payment.id, 'PENDING', { source: 'WEBHOOK_EARLY' });
    }

    // 3, 5, 6, 7, 8, 9 : déduplication + transition atomique + facture + SMS (voir PaymentsService.transition)
    const result = await this.payments.transition(payment.id, target, {
      source: 'WEBHOOK',
      providerEventId: evt.eventId,
      providerTxId: evt.transactionId,
      reason: target === 'FAILED' ? 'PROVIDER_FAILED' : undefined,
      payload: evt as any,
    });

    if (result.duplicate) this.logger.log(`Webhook ${evt.eventId} déjà traité (${result.outcome})`);
    await this.audit.log({
      action: result.changed ? 'WEBHOOK_APPLIED' : 'WEBHOOK_IGNORED',
      entity: 'Payment',
      entityId: payment.id,
      ip,
      details: { eventId: evt.eventId, outcome: result.outcome, status: result.payment.status },
    });
    return { received: true, duplicate: result.duplicate, outcome: result.outcome, status: result.payment.status };
  }
}
