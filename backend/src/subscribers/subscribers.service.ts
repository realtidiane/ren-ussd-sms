import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Language, Prisma, SubscriberStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma.service';
import { Page, PageQuery, skipTake } from '../common/pagination';
import { normalizePhone, pad } from '../common/utils';

export class CreateSubscriberDto {
  @IsOptional() @Matches(/^REN\d{3,6}$/, { message: 'Format attendu : REN001' }) number?: string;
  @IsString() @MinLength(1) @MaxLength(60) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(60) lastName!: string;
  @IsString() @MinLength(8) @MaxLength(20) phone!: string;
  @IsString() @MinLength(2) @MaxLength(160) address!: string;
  @IsString() @MinLength(2) @MaxLength(80) neighborhood!: string;
  @IsOptional() @IsEnum(Language) language?: Language;
}

export class UpdateSubscriberDto {
  @IsOptional() @IsString() @MaxLength(60) firstName?: string;
  @IsOptional() @IsString() @MaxLength(60) lastName?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsString() @MaxLength(160) address?: string;
  @IsOptional() @IsString() @MaxLength(80) neighborhood?: string;
  @IsOptional() @IsEnum(SubscriberStatus) status?: SubscriberStatus;
  @IsOptional() @IsEnum(Language) language?: Language;
}

export class SubscriberQuery extends PageQuery {
  @IsOptional() @IsEnum(SubscriberStatus) status?: SubscriberStatus;
}

@Injectable()
export class SubscribersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: SubscriberQuery): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const where: Prisma.SubscriberWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.search) {
      const s = q.search.trim();
      const digits = s.replace(/[^\d+]/g, '');
      where.OR = [
        { number: { contains: s, mode: 'insensitive' } },
        { firstName: { contains: s, mode: 'insensitive' } },
        { lastName: { contains: s, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.subscriber.findMany({
        where,
        orderBy: { number: 'asc' },
        skip,
        take,
        include: { invoices: { where: { status: { in: ['PENDING', 'OVERDUE'] } }, select: { amount: true } } },
      }),
      this.prisma.subscriber.count({ where }),
    ]);
    const data = rows.map(({ invoices, ...s }) => ({
      ...s,
      unpaidCount: invoices.length,
      unpaidAmount: invoices.reduce((a, i) => a + i.amount, 0),
    }));
    return { data, total, page, pageSize };
  }

  async get(idOrNumber: string) {
    const s = await this.prisma.subscriber.findFirst({
      where: { OR: [{ id: idOrNumber }, { number: idOrNumber.toUpperCase() }] },
      include: {
        invoices: { orderBy: { period: 'desc' } },
        payments: { orderBy: { createdAt: 'desc' }, take: 50 },
        leakReports: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });
    if (!s) throw new NotFoundException({ code: 'SUBSCRIBER_NOT_FOUND', message: 'Abonné introuvable' });
    return s;
  }

  async create(dto: CreateSubscriberDto) {
    const number = dto.number ?? (await this.nextNumber());
    try {
      return await this.prisma.subscriber.create({
        data: { ...dto, number, phone: normalizePhone(dto.phone) },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException({ code: 'SUBSCRIBER_EXISTS', message: `Le numéro d'abonné ${number} existe déjà` });
      throw e;
    }
  }

  async update(id: string, dto: UpdateSubscriberDto) {
    await this.get(id);
    return this.prisma.subscriber.update({
      where: { id },
      data: { ...dto, ...(dto.phone ? { phone: normalizePhone(dto.phone) } : {}) },
    });
  }

  private async nextNumber(): Promise<string> {
    const rows = await this.prisma.$queryRaw<{ max: number | null }[]>`
      SELECT MAX(CAST(SUBSTRING("number" FROM 4) AS INTEGER))::int AS max FROM "subscribers" WHERE "number" ~ '^REN[0-9]+$'`;
    return `REN${pad((rows[0]?.max ?? 0) + 1, 3)}`;
  }
}
