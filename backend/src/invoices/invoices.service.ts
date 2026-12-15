import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InvoiceStatus, Prisma } from '@prisma/client';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../common/prisma.service';
import { Page, PageQuery, skipTake } from '../common/pagination';
import { cfg } from '../common/config';

export class InvoiceQuery extends PageQuery {
  @IsOptional() @IsEnum(InvoiceStatus) status?: InvoiceStatus;
  @IsOptional() @IsString() subscriber?: string;
  @IsOptional() @IsString() period?: string;
  @IsOptional() @IsDateString() dueFrom?: string;
  @IsOptional() @IsDateString() dueTo?: string;
}

export class CreateInvoiceDto {
  @IsString() subscriberNumber!: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Période attendue : AAAA-MM' }) period!: string;
  @Type(() => Number) @IsInt() @Min(100) @Max(10_000_000) amount!: number;
  @IsDateString() dueDate!: string;
}

const PAYABLE: InvoiceStatus[] = ['PENDING', 'OVERDUE'];

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);
  constructor(private readonly prisma: PrismaService) {}

  async list(q: InvoiceQuery): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const where: Prisma.InvoiceWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.period) where.period = q.period;
    if (q.subscriber) where.subscriber = { number: q.subscriber.toUpperCase() };
    if (q.dueFrom || q.dueTo) where.dueDate = { ...(q.dueFrom ? { gte: new Date(q.dueFrom) } : {}), ...(q.dueTo ? { lte: new Date(q.dueTo) } : {}) };
    if (q.search) {
      where.OR = [
        { reference: { contains: q.search, mode: 'insensitive' } },
        { subscriber: { number: { contains: q.search, mode: 'insensitive' } } },
        { subscriber: { lastName: { contains: q.search, mode: 'insensitive' } } },
        { subscriber: { firstName: { contains: q.search, mode: 'insensitive' } } },
      ];
    }
    const [data, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        orderBy: [{ dueDate: 'desc' }, { reference: 'asc' }],
        skip,
        take,
        include: { subscriber: { select: { id: true, number: true, firstName: true, lastName: true, phone: true } } },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { data, total, page, pageSize };
  }

  async get(id: string) {
    const inv = await this.prisma.invoice.findFirst({
      where: { OR: [{ id }, { reference: id }] },
      include: { subscriber: true, payments: { orderBy: { createdAt: 'desc' } } },
    });
    if (!inv) throw new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Facture introuvable' });
    return inv;
  }

  async bySubscriberNumber(number: string) {
    const sub = await this.prisma.subscriber.findUnique({ where: { number: number.toUpperCase() } });
    if (!sub) throw new NotFoundException({ code: 'SUBSCRIBER_NOT_FOUND', message: 'Abonné introuvable' });
    const invoices = await this.prisma.invoice.findMany({ where: { subscriberId: sub.id }, orderBy: { period: 'desc' } });
    return { subscriber: sub, invoices };
  }

  /** Factures payables d'un abonné, la plus ancienne échéance d'abord. */
  payableFor(subscriberId: string) {
    return this.prisma.invoice.findMany({
      where: { subscriberId, status: { in: PAYABLE } },
      orderBy: [{ dueDate: 'asc' }, { period: 'asc' }],
    });
  }

  async create(dto: CreateInvoiceDto) {
    const sub = await this.prisma.subscriber.findUnique({ where: { number: dto.subscriberNumber.toUpperCase() } });
    if (!sub) throw new NotFoundException({ code: 'SUBSCRIBER_NOT_FOUND', message: 'Abonné introuvable' });
    const reference = `FAC-${dto.period}-${sub.number}`;
    try {
      return await this.prisma.invoice.create({
        data: {
          reference,
          subscriberId: sub.id,
          period: dto.period,
          amount: dto.amount,
          issuedAt: new Date(),
          dueDate: new Date(dto.dueDate),
          status: new Date(dto.dueDate) < new Date() ? 'OVERDUE' : 'PENDING',
        },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException({ code: 'INVOICE_EXISTS', message: 'Une facture existe déjà pour cet abonné et cette période' });
      throw e;
    }
  }

  /**
   * Annulation sous verrou de ligne : l'initiation d'un paiement prend le même verrou (SELECT … FOR UPDATE),
   * donc soit le paiement voit la facture annulée, soit l'annulation voit le paiement. Jamais les deux.
   */
  async cancel(id: string) {
    const found = await this.get(id);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${found.id} FOR UPDATE`;
      const inv = await tx.invoice.findUniqueOrThrow({
        where: { id: found.id },
        include: { payments: { where: { status: { in: ['CREATED', 'PENDING', 'SUCCESS'] } }, select: { id: true } } },
      });
      if (!PAYABLE.includes(inv.status)) throw new BadRequestException({ code: 'INVOICE_NOT_CANCELLABLE', message: 'Seules les factures impayées peuvent être annulées' });
      if (inv.payments.length) {
        throw new ConflictException({ code: 'PAYMENT_IN_PROGRESS', message: 'Un paiement est en cours pour cette facture' });
      }
      return tx.invoice.update({ where: { id: inv.id }, data: { status: 'CANCELLED' } });
    });
  }

  /** Passe en retard les factures échues non payées. */
  @Cron(CronExpression.EVERY_HOUR)
  async markOverdue(): Promise<number> {
    if (!cfg.jobsEnabled) return 0;
    const r = await this.prisma.invoice.updateMany({
      where: { status: 'PENDING', dueDate: { lt: new Date() } },
      data: { status: 'OVERDUE' },
    });
    if (r.count) this.logger.log(`${r.count} facture(s) passée(s) en retard`);
    return r.count;
  }
}
