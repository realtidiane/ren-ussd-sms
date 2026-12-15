import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Payment, Prisma, SmsStatus, SmsType, Subscriber } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';
import { PrismaService, Tx } from '../common/prisma.service';
import { Page, PageQuery, skipTake } from '../common/pagination';
import { formatFcfa } from '../common/utils';
import { cfg } from '../common/config';
import { t } from '../i18n';

export class SmsQuery extends PageQuery {
  @IsOptional() @IsEnum(SmsStatus) status?: SmsStatus;
  @IsOptional() @IsEnum(SmsType) type?: SmsType;
}

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Enfile un SMS DANS la transaction du paiement (pattern "outbox") :
   * le reçu ne peut donc être ni perdu (même si le processus s'arrête juste après le COMMIT)
   * ni dupliqué (dedupKey UNIQUE + ON CONFLICT DO NOTHING).
   */
  async enqueueForPayment(tx: Tx, payment: Payment, subscriber: Subscriber, type: 'RECEIPT' | 'FAILURE'): Promise<string | null> {
    const m = t(subscriber.language);
    const content =
      type === 'RECEIPT' ? m.sms.receipt(subscriber.firstName, formatFcfa(payment.amount), payment.reference) : m.sms.failure();
    const dedupKey = `${type}:${payment.id}`;
    const r = await tx.smsNotification.createMany({
      data: [{ dedupKey, to: payment.phone, content, type, language: subscriber.language, paymentId: payment.id, status: 'QUEUED' }],
      skipDuplicates: true,
    });
    return r.count === 1 ? dedupKey : null;
  }

  /** Envoie (simulation) les SMS en attente d'un paiement. Atomique : un SMS n'est "claimé" qu'une fois. */
  async dispatchForPayment(paymentId: string): Promise<number> {
    const pending = await this.prisma.smsNotification.findMany({ where: { paymentId, status: { in: ['QUEUED', 'FAILED'] }, attempts: { lt: 3 } } });
    let sent = 0;
    for (const sms of pending) sent += (await this.dispatchOne(sms.id)) ? 1 : 0;
    return sent;
  }

  async dispatchOne(id: string): Promise<boolean> {
    const claimed = await this.prisma.smsNotification.updateMany({
      where: { id, status: { in: ['QUEUED', 'FAILED'] }, attempts: { lt: 3 } },
      data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, error: null },
    });
    if (claimed.count === 0) return false; // déjà envoyé par un autre processus
    const sms = await this.prisma.smsNotification.findUniqueOrThrow({ where: { id } });
    try {
      await this.gatewaySend(sms.to, sms.content);
      return true;
    } catch (e) {
      await this.prisma.smsNotification.update({ where: { id }, data: { status: 'FAILED', sentAt: null, error: (e as Error).message.slice(0, 200) } });
      return false;
    }
  }

  /** Passerelle SMS SIMULÉE : aucun envoi réel. */
  private async gatewaySend(to: string, content: string): Promise<void> {
    if (process.env.SMS_FORCE_FAIL === 'true') throw new Error('Passerelle SMS indisponible (simulation)');
    this.logger.log(`[SMS simulé] -> ${to} | ${content.replace(/\n/g, ' / ').slice(0, 90)}`);
  }

  /** Filet de sécurité : renvoie les SMS restés en file (crash entre COMMIT et envoi) ou en échec. */
  @Cron(CronExpression.EVERY_30_SECONDS)
  async sweep(): Promise<void> {
    if (!cfg.jobsEnabled) return;
    const rows = await this.prisma.smsNotification.findMany({
      where: { status: { in: ['QUEUED', 'FAILED'] }, attempts: { lt: 3 }, createdAt: { lt: new Date(Date.now() - 5_000) } },
      take: 100,
    });
    for (const r of rows) await this.dispatchOne(r.id);
  }

  async list(q: SmsQuery): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const where: Prisma.SmsNotificationWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.type) where.type = q.type;
    if (q.search) {
      where.OR = [
        { to: { contains: q.search } },
        { content: { contains: q.search, mode: 'insensitive' } },
        { payment: { reference: { contains: q.search, mode: 'insensitive' } } },
      ];
    }
    const [data, total] = await Promise.all([
      this.prisma.smsNotification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: { payment: { select: { id: true, reference: true, amount: true } } },
      }),
      this.prisma.smsNotification.count({ where }),
    ]);
    return { data, total, page, pageSize };
  }

  async get(id: string) {
    const sms = await this.prisma.smsNotification.findUnique({ where: { id }, include: { payment: true } });
    if (!sms) throw new NotFoundException({ code: 'SMS_NOT_FOUND', message: 'SMS introuvable' });
    return sms;
  }
}
