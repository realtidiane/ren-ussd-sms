import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { addDays, dayStartUtc } from '../common/utils';

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  async overview() {
    const today = dayStartUtc();
    const [subs, invoices, unpaid, paymentsToday, collected, collectedToday, pending, failed, leaks, leaksNew, discrepancies, sms] = await Promise.all([
      this.prisma.subscriber.count(),
      this.prisma.invoice.count(),
      this.prisma.invoice.aggregate({ where: { status: { in: ['PENDING', 'OVERDUE'] } }, _count: true, _sum: { amount: true } }),
      this.prisma.payment.count({ where: { createdAt: { gte: today } } }),
      this.prisma.payment.aggregate({ where: { status: 'SUCCESS' }, _sum: { amount: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { status: 'SUCCESS', confirmedAt: { gte: today } }, _sum: { amount: true }, _count: true }),
      this.prisma.payment.count({ where: { status: { in: ['CREATED', 'PENDING'] } } }),
      this.prisma.payment.count({ where: { status: { in: ['FAILED', 'EXPIRED'] } } }),
      this.prisma.leakReport.count(),
      this.prisma.leakReport.count({ where: { status: 'NEW' } }),
      this.prisma.reconciliationDiscrepancy.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
      this.prisma.smsNotification.count({ where: { status: 'SENT' } }),
    ]);
    return {
      subscribers: subs,
      invoicesIssued: invoices,
      unpaidInvoices: unpaid._count,
      unpaidAmount: unpaid._sum.amount ?? 0,
      paymentsToday,
      successfulPayments: collected._count,
      collectedTotal: collected._sum.amount ?? 0,
      collectedToday: collectedToday._sum.amount ?? 0,
      successToday: collectedToday._count,
      pendingPayments: pending,
      failedPayments: failed,
      leakReports: leaks,
      leakReportsNew: leaksNew,
      openDiscrepancies: discrepancies,
      smsSent: sms,
    };
  }

  /** Évolution quotidienne des paiements (nombre par statut + montant encaissé). */
  async paymentsEvolution(days = 14) {
    const from = addDays(dayStartUtc(), -(days - 1));
    const rows = await this.prisma.$queryRaw<{ day: Date; status: string; n: bigint; amount: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day, "status"::text AS status, COUNT(*) AS n, COALESCE(SUM("amount"),0) AS amount
      FROM "payments" WHERE "createdAt" >= ${from} GROUP BY 1, 2 ORDER BY 1`;
    const series = Array.from({ length: days }, (_, i) => {
      const d = addDays(from, i);
      return { date: d.toISOString().slice(0, 10), success: 0, failed: 0, pending: 0, collected: 0 };
    });
    const idx = new Map(series.map((s) => [s.date, s]));
    for (const r of rows) {
      const s = idx.get(new Date(r.day).toISOString().slice(0, 10));
      if (!s) continue;
      const n = Number(r.n);
      if (r.status === 'SUCCESS') { s.success += n; s.collected += Number(r.amount); }
      else if (r.status === 'FAILED' || r.status === 'EXPIRED') s.failed += n;
      else s.pending += n;
    }
    return series;
  }

  async byOperator() {
    const rows = await this.prisma.$queryRaw<{ operator: string; status: string; n: bigint; amount: bigint }[]>`
      SELECT "operator"::text AS operator, "status"::text AS status, COUNT(*) AS n, COALESCE(SUM("amount"),0) AS amount FROM "payments" GROUP BY 1, 2`;
    const labels: Record<string, string> = { ORANGE_MONEY: 'Orange Money', WAVE: 'Wave', FREE_MONEY: 'Free Money' };
    return Object.keys(labels).map((op) => {
      const mine = rows.filter((r) => r.operator === op);
      const succ = mine.find((r) => r.status === 'SUCCESS');
      return {
        operator: op,
        label: labels[op],
        payments: mine.reduce((a, r) => a + Number(r.n), 0),
        successful: Number(succ?.n ?? 0),
        collected: Number(succ?.amount ?? 0),
      };
    });
  }

  async invoicesByStatus() {
    const rows = await this.prisma.invoice.groupBy({ by: ['status'], _count: true, _sum: { amount: true } });
    const labels: Record<string, string> = { PENDING: 'En attente', PAID: 'Payée', OVERDUE: 'En retard', CANCELLED: 'Annulée' };
    return (['PENDING', 'PAID', 'OVERDUE', 'CANCELLED'] as const).map((s) => {
      const r = rows.find((x) => x.status === s);
      return { status: s, label: labels[s], count: r?._count ?? 0, amount: r?._sum.amount ?? 0 };
    });
  }

  /** Encaissements par jour, semaine ou mois. */
  async collections(granularity: 'day' | 'week' | 'month' = 'day', periods = 12) {
    const unit = granularity;
    const rows = await this.prisma.$queryRawUnsafe<{ period: Date; amount: bigint; n: bigint }[]>(
      `SELECT date_trunc('${unit}', "confirmedAt") AS period, COALESCE(SUM("amount"),0) AS amount, COUNT(*) AS n
       FROM "payments" WHERE "status" = 'SUCCESS' AND "confirmedAt" IS NOT NULL GROUP BY 1 ORDER BY 1 DESC LIMIT ${Math.min(Math.max(periods, 1), 60)}`,
    );
    return rows
      .map((r) => ({ period: new Date(r.period).toISOString().slice(0, 10), amount: Number(r.amount), count: Number(r.n) }))
      .reverse();
  }
}
