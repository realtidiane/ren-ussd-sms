import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnprocessableEntityException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Invoice, Operator, Payment, PaymentSource, PaymentStatus, Prisma } from '@prisma/client';
import { IsDateString, IsEnum, IsOptional, IsString } from 'class-validator';
import { PrismaService, Tx, isUniqueViolation } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { SmsService } from '../sms/sms.service';
import { ProviderClient, ProviderRejectedError, ProviderTimeoutError, ProviderUnavailableError } from '../provider/provider.client';
import { allowedFrom, ACTIVE_STATUSES } from './payment-state-machine';
import { cfg } from '../common/config';
import { Page, PageQuery, skipTake } from '../common/pagination';
import { pad, sha256 } from '../common/utils';

export interface TransitionCtx {
  source: string; // WEBHOOK | VERIFY | PROVIDER_CALL | SWEEPER | ...
  reason?: string;
  providerEventId?: string; // déduplication des webhooks
  providerTxId?: string;
  payload?: Prisma.InputJsonValue;
}

export interface TransitionResult {
  changed: boolean;
  duplicate: boolean;
  outcome: string; // APPLIED | DUPLICATE_EVENT | DUPLICATE_STATE | ILLEGAL_TRANSITION | CONFLICT
  payment: Payment;
}

export interface InitiateInput {
  invoiceId?: string;
  subscriberNumber?: string;
  operator: Operator;
  phone: string;
  idempotencyKey?: string;
  source: PaymentSource;
}

const PAYABLE = ['PENDING', 'OVERDUE'];
const FINAL_CHANNEL = 'payment:final';

export class PaymentListQuery extends PageQuery {
  @IsOptional() @IsEnum(PaymentStatus) status?: PaymentStatus;
  @IsOptional() @IsEnum(Operator) operator?: Operator;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsString() subscriber?: string;
}

@Injectable()
export class PaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsService.name);
  private sub?: ReturnType<RedisService['client']['duplicate']>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly sms: SmsService,
    private readonly provider: ProviderClient,
  ) {}

  /** Abonnement Redis : un état final survenu dans N'IMPORTE QUEL processus réveille les sessions USSD en attente. */
  onModuleInit() {
    this.sub = this.redis.client.duplicate();
    this.sub.on('error', (e) => this.logger.error(`Redis sub: ${e.message}`));
    void this.sub.subscribe(FINAL_CHANNEL).catch(() => undefined);
    this.sub.on('message', (_c, id) => this.wake(id));
  }
  async onModuleDestroy() {
    await this.sub?.quit().catch(() => undefined);
  }

  // ------------------------------------------------------------------ identifiants
  private async nextSeq(): Promise<number> {
    const r = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('payment_ref_seq') AS n`;
    return Number(r[0].n);
  }
  static refFor(seq: number, year = new Date().getUTCFullYear()) { return `REN-${year}-${pad(seq, 5)}`; }
  static keyFor(seq: number, year = new Date().getUTCFullYear()) { return `REN-PAYMENT-${year}-${pad(seq, 6)}`; }

  /** Clé d'idempotence générée côté serveur (ex. REN-PAYMENT-2026-000001). */
  async generateIdempotencyKey(): Promise<string> {
    return PaymentsService.keyFor(await this.nextSeq());
  }

  // ------------------------------------------------------------------ initiation
  /**
   * Initie un paiement. Garanties :
   *  - même clé d'idempotence ⇒ même paiement (aucun second appel au fournisseur) ;
   *  - un seul paiement actif par facture (verrou de ligne + index UNIQUE partiel en base) ;
   *  - le passage CREATED→PENDING est atomique : un seul appelant contacte le fournisseur.
   */
  async initiate(input: InitiateInput): Promise<{ payment: Payment; replayed: boolean }> {
    const invoice = await this.resolveInvoice(input);
    const key = input.idempotencyKey ?? (await this.generateIdempotencyKey());
    const requestHash = sha256(`${invoice.id}|${input.operator}|${input.phone}`);

    type Created = { kind: 'new'; payment: Payment } | { kind: 'replay'; payment: Payment };
    let created: Created;
    try {
      created = await this.prisma.$transaction(async (tx): Promise<Created> => {
        await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${invoice.id} FOR UPDATE`;
        const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoice.id } });

        const ins = await tx.idempotencyKey.createMany({
          data: [{ key, scope: 'PAYMENT_CREATE', requestHash, expiresAt: new Date(Date.now() + 30 * 86_400_000) }],
          skipDuplicates: true,
        });
        if (ins.count === 0) {
          const existing = await tx.idempotencyKey.findUniqueOrThrow({ where: { key } });
          if (existing.requestHash !== requestHash) {
            throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Cette clé d’idempotence a déjà été utilisée avec une requête différente' });
          }
          const p = await tx.payment.findUnique({ where: { idempotencyKey: key } });
          if (!p) throw new ConflictException({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Requête identique en cours de traitement' });
          return { kind: 'replay', payment: p };
        }

        if (!PAYABLE.includes(inv.status)) {
          throw new ConflictException({
            code: inv.status === 'PAID' ? 'INVOICE_ALREADY_PAID' : 'INVOICE_NOT_PAYABLE',
            message: inv.status === 'PAID' ? 'Cette facture est déjà payée' : `Facture non payable (statut ${inv.status})`,
          });
        }
        const active = await tx.payment.findFirst({ where: { invoiceId: inv.id, status: { in: ACTIVE_STATUSES } } });
        if (active) {
          throw new ConflictException({ code: 'PAYMENT_ALREADY_IN_PROGRESS', message: 'Un paiement est déjà en cours ou confirmé pour cette facture', paymentId: active.id, reference: active.reference, status: active.status });
        }

        const seq = await this.nextSeqTx(tx);
        const payment = await tx.payment.create({
          data: {
            reference: PaymentsService.refFor(seq),
            idempotencyKey: key,
            invoiceId: inv.id,
            subscriberId: inv.subscriberId,
            amount: inv.amount,
            operator: input.operator,
            phone: input.phone,
            source: input.source,
            status: 'CREATED',
          },
        });
        await tx.idempotencyKey.update({ where: { key }, data: { paymentId: payment.id, responseStatus: 201 } });
        await tx.paymentEvent.create({ data: { paymentId: payment.id, type: 'CREATED', toStatus: 'CREATED', source: input.source, payload: { key } } });
        return { kind: 'new', payment };
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        // Course perdue contre l'index unique partiel / la clé unique : on retombe sur le paiement gagnant.
        const winner = await this.prisma.payment.findFirst({
          where: { OR: [{ idempotencyKey: key }, { invoiceId: invoice.id, status: { in: ACTIVE_STATUSES } }] },
          orderBy: { createdAt: 'asc' },
        });
        if (winner?.idempotencyKey === key) return { payment: winner, replayed: true };
        throw new ConflictException({ code: 'PAYMENT_ALREADY_IN_PROGRESS', message: 'Un paiement est déjà en cours ou confirmé pour cette facture', paymentId: winner?.id, reference: winner?.reference, status: winner?.status });
      }
      throw e;
    }

    let payment = created.payment;
    // Un paiement resté CREATED (crash avant l'appel fournisseur) est repris ici ; sinon aucun nouvel appel.
    if (payment.status === 'CREATED') payment = await this.startProvider(payment);
    else payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    return { payment, replayed: created.kind === 'replay' };
  }

  private async nextSeqTx(tx: Tx): Promise<number> {
    const r = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('payment_ref_seq') AS n`;
    return Number(r[0].n);
  }

  private async resolveInvoice(input: InitiateInput): Promise<Invoice> {
    if (input.invoiceId) {
      const inv = await this.prisma.invoice.findFirst({ where: { OR: [{ id: input.invoiceId }, { reference: input.invoiceId }] } });
      if (!inv) throw new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Facture introuvable' });
      return inv;
    }
    if (!input.subscriberNumber) throw new BadRequestException({ code: 'MISSING_TARGET', message: 'invoiceId ou subscriberNumber requis' });
    const sub = await this.prisma.subscriber.findUnique({ where: { number: input.subscriberNumber.toUpperCase() } });
    if (!sub) throw new NotFoundException({ code: 'SUBSCRIBER_NOT_FOUND', message: 'Abonné introuvable' });
    const inv = await this.prisma.invoice.findFirst({
      where: { subscriberId: sub.id, status: { in: ['PENDING', 'OVERDUE'] } },
      orderBy: [{ dueDate: 'asc' }, { period: 'asc' }],
    });
    if (!inv) throw new ConflictException({ code: 'NO_PAYABLE_INVOICE', message: 'Aucune facture à payer pour cet abonné' });
    return inv;
  }

  /** CREATED → PENDING (atomique) puis appel du fournisseur. Ne conclut JAMAIS sur la seule réponse HTTP. */
  private async startProvider(payment: Payment): Promise<Payment> {
    const claim = await this.transition(payment.id, 'PENDING', { source: 'INITIATE' });
    if (!claim.changed) return claim.payment; // un autre appelant a déjà pris la main

    try {
      const r = await this.provider.create({
        merchantRef: payment.reference,
        amount: payment.amount,
        operator: payment.operator,
        phone: payment.phone,
        callbackUrl: `${cfg.publicBaseUrl}/api/webhooks/mobile-money`,
      });
      // N'écrase pas un providerTxId déjà posé par un webhook arrivé AVANT cette réponse.
      await this.prisma.payment.updateMany({ where: { id: payment.id, providerTxId: null }, data: { providerTxId: r.txId } }).catch(() => undefined);
      await this.prisma.paymentEvent.create({ data: { paymentId: payment.id, type: 'PROVIDER_CALL', source: 'PROVIDER', outcome: 'ACCEPTED', payload: { txId: r.txId } } });
    } catch (e) {
      const kind = e instanceof ProviderTimeoutError ? 'TIMEOUT' : e instanceof ProviderRejectedError ? 'REJECTED' : 'UNAVAILABLE';
      await this.prisma.paymentEvent.create({ data: { paymentId: payment.id, type: 'PROVIDER_CALL', source: 'PROVIDER', outcome: kind, payload: { error: (e as Error).message } } });
      if (e instanceof ProviderRejectedError) {
        await this.transition(payment.id, 'FAILED', { source: 'PROVIDER_CALL', reason: `PROVIDER_REJECTED_${e.status}` });
      } else {
        // Timeout / indisponibilité : résultat INCONNU. On vérifie auprès du fournisseur ; sinon le paiement reste PENDING.
        await this.verifyAndApply(payment.id, 'VERIFY_AFTER_ERROR').catch(() => undefined);
      }
    }
    return this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  }

  // ------------------------------------------------------------------ transitions
  /**
   * Transition atomique : verrou de ligne + UPDATE conditionnel sur les états sources autorisés.
   * Un événement dupliqué (même providerEventId) ou une transition illégale ne modifie RIEN.
   */
  async transition(paymentId: string, to: PaymentStatus, ctx: TransitionCtx): Promise<TransitionResult> {
    const from = allowedFrom(to);
    let result: TransitionResult;
    try {
      result = await this.prisma.$transaction(async (tx): Promise<TransitionResult> => {
        const locked = await tx.$queryRaw<{ status: PaymentStatus }[]>`SELECT "status" FROM "payments" WHERE id = ${paymentId} FOR UPDATE`;
        if (!locked.length) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Paiement introuvable' });
        const current = locked[0].status;

        if (ctx.providerEventId) {
          const ins = await tx.paymentEvent.createMany({
            data: [{ paymentId, providerEventId: ctx.providerEventId, type: 'WEBHOOK', toStatus: to, source: ctx.source, outcome: 'RECEIVED', payload: ctx.payload }],
            skipDuplicates: true,
          });
          if (ins.count === 0) {
            return { changed: false, duplicate: true, outcome: 'DUPLICATE_EVENT', payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }) };
          }
        }

        const finishEvent = async (outcome: string, fromStatus: PaymentStatus) => {
          if (ctx.providerEventId) {
            await tx.paymentEvent.update({ where: { providerEventId: ctx.providerEventId }, data: { outcome, fromStatus } });
          } else {
            await tx.paymentEvent.create({ data: { paymentId, type: 'TRANSITION', fromStatus, toStatus: to, source: ctx.source, outcome, payload: { reason: ctx.reason ?? null } } });
          }
        };

        if (!from.includes(current)) {
          const outcome = current === to ? 'DUPLICATE_STATE' : 'ILLEGAL_TRANSITION';
          await finishEvent(outcome, current);
          return { changed: false, duplicate: current === to, outcome, payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }) };
        }

        const upd = await tx.payment.updateMany({
          where: { id: paymentId, status: { in: from } },
          data: { status: to, ...(to === 'SUCCESS' ? { confirmedAt: new Date() } : {}), ...(ctx.reason ? { failureReason: ctx.reason } : {}) },
        });
        if (upd.count === 0) {
          await finishEvent('ILLEGAL_TRANSITION', current);
          return { changed: false, duplicate: false, outcome: 'ILLEGAL_TRANSITION', payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }) };
        }
        if (ctx.providerTxId) {
          await tx.payment.updateMany({ where: { id: paymentId, providerTxId: null }, data: { providerTxId: ctx.providerTxId } });
        }

        const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
        let outcome = 'APPLIED';
        if (to === 'SUCCESS') {
          const inv = await tx.invoice.updateMany({ where: { id: payment.invoiceId, status: { in: ['PENDING', 'OVERDUE'] } }, data: { status: 'PAID', paidAt: new Date() } });
          if (inv.count === 0) outcome = 'APPLIED_INVOICE_ALREADY_SETTLED'; // argent encaissé mais facture déjà soldée : à traiter via rapprochement
          const sub = await tx.subscriber.findUniqueOrThrow({ where: { id: payment.subscriberId } });
          await this.sms.enqueueForPayment(tx, payment, sub, 'RECEIPT');
        } else if (to === 'FAILED') {
          const sub = await tx.subscriber.findUniqueOrThrow({ where: { id: payment.subscriberId } });
          await this.sms.enqueueForPayment(tx, payment, sub, 'FAILURE');
        }
        await finishEvent(outcome, current);
        return { changed: true, duplicate: false, outcome, payment };
      });
    } catch (e) {
      if (to === 'SUCCESS' && isUniqueViolation(e)) {
        // Confirmation tardive d'un paiement EXPIRÉ alors qu'un autre paiement actif existe : la base refuse (index unique partiel).
        await this.prisma.paymentEvent.create({
          data: { paymentId, type: 'TRANSITION', toStatus: 'SUCCESS', source: ctx.source, outcome: 'CONFLICT_DUPLICATE_PAYMENT', payload: { providerEventId: ctx.providerEventId ?? null } },
        });
        this.logger.error(`Confirmation en conflit (double paiement potentiel) pour ${paymentId} : à rapprocher/rembourser`);
        const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
        return { changed: false, duplicate: false, outcome: 'CONFLICT', payment };
      }
      throw e;
    }

    if (result.changed) this.notifyFinal(paymentId, to);
    if (result.changed && (to === 'SUCCESS' || to === 'FAILED')) {
      await this.sms.dispatchForPayment(paymentId).catch((err) => this.logger.error(`SMS: ${(err as Error).message}`));
    }
    return result;
  }

  /** Réveille les sessions USSD en attente d'un état final (évite d'interroger la base en boucle). */
  private readonly finalWaiters = new Map<string, Set<() => void>>();
  private notifyFinal(paymentId: string, to: PaymentStatus) {
    if (to !== 'SUCCESS' && to !== 'FAILED' && to !== 'EXPIRED') return;
    this.wake(paymentId);
    void this.redis.client.publish(FINAL_CHANNEL, paymentId).catch(() => undefined); // autres processus
  }
  private wake(paymentId: string) {
    const set = this.finalWaiters.get(paymentId);
    if (set) for (const w of [...set]) w();
  }
  /** Attend soit la notification locale, soit `ms` (sondage de secours : autre instance, webhook perdu…). */
  private waitSignal(paymentId: string, ms: number): Promise<void> {
    return new Promise((resolve) => {
      let set = this.finalWaiters.get(paymentId);
      if (!set) this.finalWaiters.set(paymentId, (set = new Set()));
      const done = () => { clearTimeout(timer); set!.delete(done); if (!set!.size) this.finalWaiters.delete(paymentId); resolve(); };
      const timer = setTimeout(done, ms);
      set.add(done);
    });
  }

  // ------------------------------------------------------------------ vérification auprès du fournisseur
  /** Interroge le fournisseur (source de vérité) et applique le résultat via la machine à états. */
  async verifyAndApply(paymentId: string, source = 'VERIFY'): Promise<Payment> {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Paiement introuvable' });
    if (p.status === 'SUCCESS' || p.status === 'FAILED' || p.status === 'CREATED') return p;

    let view;
    try {
      view = await this.provider.getByRef(p.reference);
    } catch (e) {
      if (e instanceof ProviderTimeoutError || e instanceof ProviderUnavailableError || e instanceof ProviderRejectedError) return p; // incertain : on ne conclut pas
      throw e;
    }

    const age = Date.now() - p.createdAt.getTime();
    if (!view) {
      if (p.status === 'PENDING' && age > cfg.paymentExpiryMs) {
        await this.transition(p.id, 'EXPIRED', { source, reason: 'NOT_FOUND_AT_PROVIDER' });
      }
      return this.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    }
    if (view.amount !== p.amount) {
      // Montant différent chez le fournisseur : jamais de confirmation. L'écart est journalisé une seule fois
      // (le balayeur repasse toutes les 30 s), puis le paiement expire pour ne pas bloquer la facture ;
      // le rapprochement signale l'écart (remboursement à traiter).
      const logged = await this.prisma.paymentEvent.count({ where: { paymentId: p.id, type: 'VERIFY', outcome: 'AMOUNT_MISMATCH' } });
      if (!logged) {
        await this.prisma.paymentEvent.create({ data: { paymentId: p.id, type: 'VERIFY', source, outcome: 'AMOUNT_MISMATCH', payload: { renAmount: p.amount, providerAmount: view.amount } } });
      }
      if (p.status === 'PENDING' && age > cfg.paymentExpiryMs) {
        await this.transition(p.id, 'EXPIRED', { source, reason: 'AMOUNT_MISMATCH' });
        return this.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
      }
      return p;
    }
    if (view.status === 'SUCCESS') await this.transition(p.id, 'SUCCESS', { source, providerTxId: view.txId, payload: { verified: true } });
    else if (view.status === 'FAILED') await this.transition(p.id, 'FAILED', { source, providerTxId: view.txId, reason: 'PROVIDER_FAILED' });
    else if (p.status === 'PENDING' && age > cfg.paymentExpiryMs) await this.transition(p.id, 'EXPIRED', { source, reason: 'STILL_PENDING_AT_PROVIDER' });
    return this.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
  }

  /** Attend un état final (USSD) : sondage de la base ; vérification fournisseur si le webhook tarde. */
  async waitForFinal(paymentId: string, maxMs: number): Promise<Payment> {
    const start = Date.now();
    let verified = false;
    for (;;) {
      const p = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (p.status === 'SUCCESS' || p.status === 'FAILED' || p.status === 'EXPIRED') return p;
      const elapsed = Date.now() - start;
      if (elapsed >= maxMs) return p;
      if (!verified && elapsed > Math.min(1500, maxMs / 2)) {
        verified = true;
        const v = await this.verifyAndApply(paymentId, 'VERIFY_WAIT').catch(() => p);
        if (v.status === 'SUCCESS' || v.status === 'FAILED') return v;
      }
      await this.waitSignal(paymentId, Math.min(400, Math.max(maxMs - elapsed, 1)));
    }
  }

  // ------------------------------------------------------------------ jobs
  @Cron(CronExpression.EVERY_30_SECONDS)
  async sweepPending(): Promise<void> {
    if (!cfg.jobsEnabled) return;
    // CREATED jamais envoyé (crash) : échec sûr, aucune demande n'a atteint le fournisseur.
    const stale = await this.prisma.payment.findMany({ where: { status: 'CREATED', createdAt: { lt: new Date(Date.now() - 120_000) } }, take: 50 });
    for (const p of stale) await this.transition(p.id, 'FAILED', { source: 'SWEEPER', reason: 'NEVER_SENT' }).catch(() => undefined);

    const pending = await this.prisma.payment.findMany({
      where: { status: 'PENDING', updatedAt: { lt: new Date(Date.now() - cfg.paymentVerifyAfterMs) } },
      orderBy: { updatedAt: 'asc' },
      take: 50,
    });
    for (const p of pending) await this.verifyAndApply(p.id, 'SWEEPER').catch((e) => this.logger.warn(`verify ${p.reference}: ${e.message}`));
  }

  // ------------------------------------------------------------------ lecture
  async list(q: PaymentListQuery): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const where: Prisma.PaymentWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.operator) where.operator = q.operator;
    if (q.subscriber) where.subscriber = { number: q.subscriber.toUpperCase() };
    if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
    if (q.search) {
      where.OR = [
        { reference: { contains: q.search, mode: 'insensitive' } },
        { idempotencyKey: { contains: q.search, mode: 'insensitive' } },
        { phone: { contains: q.search } },
        { subscriber: { number: { contains: q.search, mode: 'insensitive' } } },
        { subscriber: { lastName: { contains: q.search, mode: 'insensitive' } } },
        { subscriber: { firstName: { contains: q.search, mode: 'insensitive' } } },
      ];
    }
    const [data, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: { subscriber: { select: { id: true, number: true, firstName: true, lastName: true } }, invoice: { select: { reference: true, period: true } } },
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { data, total, page, pageSize };
  }

  async get(idOrRef: string) {
    const p = await this.prisma.payment.findFirst({
      where: { OR: [{ id: idOrRef }, { reference: idOrRef }] },
      include: {
        subscriber: true,
        invoice: true,
        events: { orderBy: { createdAt: 'asc' } },
        sms: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!p) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Paiement introuvable' });
    const providerTx = p.providerTxId
      ? await this.prisma.providerTransaction.findUnique({ where: { txId: p.providerTxId } })
      : await this.prisma.providerTransaction.findFirst({ where: { merchantRef: p.reference } });
    return { ...p, providerTx };
  }

  /** Statut courant ; si le paiement est en attente, il est revérifié auprès du fournisseur. */
  async status(idOrRef: string) {
    const base = await this.prisma.payment.findFirst({ where: { OR: [{ id: idOrRef }, { reference: idOrRef }] } });
    if (!base) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Paiement introuvable' });
    const p = base.status === 'PENDING' || base.status === 'EXPIRED' ? await this.verifyAndApply(base.id, 'STATUS_CHECK').catch(() => base) : base;
    return { id: p.id, reference: p.reference, status: p.status, amount: p.amount, operator: p.operator, confirmedAt: p.confirmedAt, failureReason: p.failureReason, updatedAt: p.updatedAt };
  }

  activeForInvoice(invoiceId: string) {
    return this.prisma.payment.findFirst({ where: { invoiceId, status: { in: ACTIVE_STATUSES } }, orderBy: { createdAt: 'desc' } });
  }
}
