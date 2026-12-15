import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DiscrepancyType, Payment, Prisma, ProviderTransaction, ResolutionStatus, Severity } from '@prisma/client';
import { IsDateString, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../common/prisma.service';
import { Page, PageQuery, skipTake } from '../common/pagination';
import { addDays, dayStartUtc } from '../common/utils';
import { cfg } from '../common/config';

export class RunReconciliationDto {
  @IsOptional() @IsDateString() date?: string;
}
export class DiscrepancyQuery extends PageQuery {
  @IsOptional() @IsEnum(ResolutionStatus) status?: ResolutionStatus;
  @IsOptional() @IsEnum(DiscrepancyType) type?: DiscrepancyType;
  @IsOptional() @IsEnum(Severity) severity?: Severity;
  @IsOptional() @IsString() runId?: string;
}
export class ResolveDiscrepancyDto {
  @IsEnum(ResolutionStatus) status!: ResolutionStatus;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

interface Found {
  reference: string;
  type: DiscrepancyType;
  severity: Severity;
  renAmount: number | null;
  providerAmount: number | null;
  paymentId?: string;
  providerTxId?: string;
  note: string;
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);
  constructor(private readonly prisma: PrismaService) {}

  /** Rapprochement quotidien automatique (23:55) du jour courant. */
  @Cron('55 23 * * *')
  async scheduled() {
    if (!cfg.jobsEnabled) return;
    await this.run(undefined, 'SCHEDULED', 'système').catch((e) => this.logger.error(`Rapprochement planifié: ${e.message}`));
  }

  /**
   * Compare les paiements REN d'un jour et le relevé du fournisseur (provider_transactions) et
   * enregistre CHAQUE écart (règles déterministes, voir docs/architecture.md).
   */
  async run(date?: string, trigger: 'MANUAL' | 'SCHEDULED' = 'MANUAL', by?: string) {
    const start = dayStartUtc(date);
    const end = addDays(start, 1);
    const run = await this.prisma.reconciliationRun.create({ data: { date: start, trigger, triggeredBy: by } });
    try {
      const [payments, provTxs] = await Promise.all([
        this.prisma.payment.findMany({ where: { createdAt: { gte: start, lt: end } } }),
        this.prisma.providerTransaction.findMany({ where: { createdAt: { gte: start, lt: end } } }),
      ]);
      const found = await this.detect(payments, provTxs);
      if (found.length) {
        await this.prisma.reconciliationDiscrepancy.createMany({
          data: found.map((f) => ({ runId: run.id, date: start, status: 'OPEN' as const, ...f })),
        });
      }
      const compared = new Set([...payments.map((p) => p.reference), ...provTxs.map((t) => t.merchantRef)]).size;
      return await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: { status: 'COMPLETED', finishedAt: new Date(), renCount: payments.length, providerCount: provTxs.length, comparedCount: compared, anomalyCount: found.length },
        include: { discrepancies: true },
      });
    } catch (e) {
      await this.prisma.reconciliationRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: new Date(), error: (e as Error).message.slice(0, 500) } });
      throw e;
    }
  }

  /** Cœur de la détection : fonction déterministe testée avec des écarts injectés. */
  private async detect(payments: Payment[], provTxs: ProviderTransaction[]): Promise<Found[]> {
    const out: Found[] = [];
    const byRef = new Map<string, ProviderTransaction[]>();
    for (const t of provTxs) byRef.set(t.merchantRef, [...(byRef.get(t.merchantRef) ?? []), t]);
    const usedTx = new Set<string>();

    // Les transactions fournisseur d'un autre jour référencées par un paiement du jour sont rapatriées.
    const needIds = payments.filter((p) => p.providerTxId).map((p) => p.providerTxId!);
    const extra = needIds.length ? await this.prisma.providerTransaction.findMany({ where: { txId: { in: needIds } } }) : [];
    const byTxId = new Map<string, ProviderTransaction>([...provTxs, ...extra].map((t) => [t.txId, t]));

    for (const p of payments) {
      let list = byRef.get(p.reference);
      if (!list && p.providerTxId && byTxId.has(p.providerTxId)) {
        const linked = byTxId.get(p.providerTxId)!;
        if (linked.merchantRef !== p.reference) {
          usedTx.add(linked.txId);
          out.push({
            reference: p.reference, type: 'REFERENCE_MISMATCH', severity: 'HIGH', renAmount: p.amount, providerAmount: linked.amount,
            paymentId: p.id, providerTxId: linked.txId, note: `Référence REN ${p.reference} ≠ référence fournisseur ${linked.merchantRef} (transaction ${linked.txId})`,
          });
          if (linked.amount !== p.amount) {
            out.push({ reference: p.reference, type: 'AMOUNT_MISMATCH', severity: 'HIGH', renAmount: p.amount, providerAmount: linked.amount, paymentId: p.id, providerTxId: linked.txId, note: 'Montants différents (transaction rattachée par identifiant)' });
          }
          continue;
        }
        list = [linked];
      }

      if (!list || !list.length) {
        if (p.status === 'SUCCESS') {
          out.push({ reference: p.reference, type: 'MISSING_AT_PROVIDER', severity: 'CRITICAL', renAmount: p.amount, providerAmount: null, paymentId: p.id, note: 'Paiement confirmé chez REN mais absent du relevé du fournisseur' });
        } else if (p.status === 'PENDING' || p.status === 'CREATED') {
          // traité ci-dessous (STALE_PENDING) si trop ancien
        }
      } else {
        list.forEach((t) => usedTx.add(t.txId));
        const successes = list.filter((t) => t.status === 'SUCCESS');
        if (list.length > 1) {
          out.push({
            reference: p.reference, type: 'DUPLICATE_TRANSACTION', severity: successes.length > 1 ? 'CRITICAL' : 'HIGH', renAmount: p.amount,
            providerAmount: list.reduce((a, t) => a + t.amount, 0), paymentId: p.id, providerTxId: list.map((t) => t.txId).join(','),
            note: `${list.length} transactions fournisseur (${successes.length} réussie(s)) pour la même référence`,
          });
        }
        const main = successes[0] ?? list[0];
        if (main.amount !== p.amount) {
          out.push({ reference: p.reference, type: 'AMOUNT_MISMATCH', severity: 'HIGH', renAmount: p.amount, providerAmount: main.amount, paymentId: p.id, providerTxId: main.txId, note: `Montant REN ${p.amount} ≠ fournisseur ${main.amount}` });
        }
        const renOk = p.status === 'SUCCESS';
        const provOk = main.status === 'SUCCESS';
        if (renOk && main.status === 'FAILED') {
          out.push({ reference: p.reference, type: 'STATUS_MISMATCH', severity: 'CRITICAL', renAmount: p.amount, providerAmount: main.amount, paymentId: p.id, providerTxId: main.txId, note: 'Payé chez REN mais ÉCHEC chez le fournisseur' });
        } else if (!renOk && provOk && p.status !== 'PENDING' && p.status !== 'CREATED') {
          out.push({ reference: p.reference, type: 'STATUS_MISMATCH', severity: 'CRITICAL', renAmount: p.amount, providerAmount: main.amount, paymentId: p.id, providerTxId: main.txId, note: `Réussi chez le fournisseur mais ${p.status} chez REN (argent encaissé non reconnu)` });
        }
        if (p.providerTxId && p.providerTxId !== main.txId && !list.some((t) => t.txId === p.providerTxId)) {
          out.push({ reference: p.reference, type: 'REFERENCE_MISMATCH', severity: 'MEDIUM', renAmount: p.amount, providerAmount: main.amount, paymentId: p.id, providerTxId: main.txId, note: `Identifiant fournisseur enregistré (${p.providerTxId}) ≠ ${main.txId}` });
        }
      }

      if ((p.status === 'PENDING' || p.status === 'CREATED') && Date.now() - p.createdAt.getTime() > cfg.reconciliationStaleMs) {
        out.push({ reference: p.reference, type: 'STALE_PENDING', severity: 'MEDIUM', renAmount: p.amount, providerAmount: list?.[0]?.amount ?? null, paymentId: p.id, note: `Paiement ${p.status} depuis plus de ${Math.round(cfg.reconciliationStaleMs / 60000)} min` });
      }
    }

    // Transactions du fournisseur sans paiement REN
    const known = new Set((await this.prisma.payment.findMany({ where: { reference: { in: [...byRef.keys()] } }, select: { reference: true } })).map((p) => p.reference));
    for (const [ref, list] of byRef) {
      if (known.has(ref)) continue;
      const unmatched = list.filter((t) => !usedTx.has(t.txId));
      if (!unmatched.length) continue;
      if (list.length > 1) {
        out.push({ reference: ref, type: 'DUPLICATE_TRANSACTION', severity: 'HIGH', renAmount: null, providerAmount: list.reduce((a, t) => a + t.amount, 0), providerTxId: list.map((t) => t.txId).join(','), note: `${list.length} transactions fournisseur pour une même référence inconnue de REN` });
      }
      const main = unmatched.find((t) => t.status === 'SUCCESS') ?? unmatched[0];
      // rattachement éventuel par identifiant fournisseur (référence altérée)
      const linked = await this.prisma.payment.findFirst({ where: { providerTxId: { in: unmatched.map((t) => t.txId) } } });
      if (linked) continue; // déjà signalé en REFERENCE_MISMATCH côté paiement
      out.push({
        reference: ref, type: 'MISSING_AT_REN', severity: main.status === 'SUCCESS' ? 'CRITICAL' : main.status === 'PENDING' ? 'MEDIUM' : 'LOW',
        renAmount: null, providerAmount: main.amount, providerTxId: main.txId, note: `Transaction fournisseur ${main.txId} (${main.status}) sans paiement correspondant chez REN`,
      });
    }
    return out;
  }

  async runs(q: PageQuery): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const [data, total] = await Promise.all([
      this.prisma.reconciliationRun.findMany({ orderBy: { startedAt: 'desc' }, skip, take }),
      this.prisma.reconciliationRun.count(),
    ]);
    return { data, total, page, pageSize };
  }

  async getRun(id: string) {
    const run = await this.prisma.reconciliationRun.findUnique({ where: { id }, include: { discrepancies: { orderBy: [{ severity: 'desc' }, { createdAt: 'asc' }] } } });
    if (!run) throw new NotFoundException({ code: 'RUN_NOT_FOUND', message: 'Rapprochement introuvable' });
    return run;
  }

  async discrepancies(q: DiscrepancyQuery): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const where: Prisma.ReconciliationDiscrepancyWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.type) where.type = q.type;
    if (q.severity) where.severity = q.severity;
    if (q.runId) where.runId = q.runId;
    if (q.search) where.OR = [{ reference: { contains: q.search, mode: 'insensitive' } }, { note: { contains: q.search, mode: 'insensitive' } }];
    const [data, total] = await Promise.all([
      this.prisma.reconciliationDiscrepancy.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip, take }),
      this.prisma.reconciliationDiscrepancy.count({ where }),
    ]);
    return { data, total, page, pageSize };
  }

  async resolve(id: string, dto: ResolveDiscrepancyDto, by: string) {
    const d = await this.prisma.reconciliationDiscrepancy.findUnique({ where: { id } });
    if (!d) throw new NotFoundException({ code: 'DISCREPANCY_NOT_FOUND', message: 'Écart introuvable' });
    const done = dto.status === 'RESOLVED' || dto.status === 'IGNORED';
    return this.prisma.reconciliationDiscrepancy.update({
      where: { id },
      data: { status: dto.status, resolutionNote: dto.note ?? d.resolutionNote, resolvedBy: done ? by : null, resolvedAt: done ? new Date() : null },
    });
  }
}
