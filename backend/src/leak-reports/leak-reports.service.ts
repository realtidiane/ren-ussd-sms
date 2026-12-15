import { Injectable, NotFoundException } from '@nestjs/common';
import { LeakReport, LeakStatus, Prisma } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma.service';
import { Page, PageQuery, skipTake } from '../common/pagination';
import { pad } from '../common/utils';

export const LEAK_TYPES = ['CONDUITE', 'COMPTEUR', 'BORNE', 'AUTRE'] as const;

export class CreateLeakDto {
  @IsString() @MaxLength(20) subscriberNumber!: string;
  @IsIn(LEAK_TYPES as unknown as string[]) type!: string;
  @IsString() @MinLength(3) @MaxLength(200) location!: string;
  @IsString() @MinLength(3) @MaxLength(1000) description!: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
}

export class UpdateLeakDto {
  @IsOptional() @IsEnum(LeakStatus) status?: LeakStatus;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class LeakQuery extends PageQuery {
  @IsOptional() @IsEnum(LeakStatus) status?: LeakStatus;
}

@Injectable()
export class LeakReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: { subscriberNumber: string; type: string; location: string; description: string; phone?: string }): Promise<LeakReport> {
    const sub = await this.prisma.subscriber.findUnique({ where: { number: dto.subscriberNumber.toUpperCase() } });
    if (!sub) throw new NotFoundException({ code: 'SUBSCRIBER_NOT_FOUND', message: 'Abonné introuvable' });
    const seq = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('leak_ref_seq') AS n`;
    return this.prisma.leakReport.create({
      data: {
        reference: `FUI-${new Date().getUTCFullYear()}-${pad(Number(seq[0].n), 5)}`,
        subscriberId: sub.id,
        subscriberNumber: sub.number,
        phone: dto.phone ?? sub.phone,
        type: dto.type,
        location: dto.location,
        description: dto.description,
      },
    });
  }

  async list(q: LeakQuery): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const where: Prisma.LeakReportWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.search) {
      where.OR = [
        { subscriberNumber: { contains: q.search, mode: 'insensitive' } },
        { reference: { contains: q.search, mode: 'insensitive' } },
        { location: { contains: q.search, mode: 'insensitive' } },
        { description: { contains: q.search, mode: 'insensitive' } },
      ];
    }
    const [data, total] = await Promise.all([
      this.prisma.leakReport.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: { subscriber: { select: { firstName: true, lastName: true, neighborhood: true } } },
      }),
      this.prisma.leakReport.count({ where }),
    ]);
    return { data, total, page, pageSize };
  }

  async update(id: string, dto: UpdateLeakDto, handledBy: string) {
    const r = await this.prisma.leakReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException({ code: 'LEAK_NOT_FOUND', message: 'Signalement introuvable' });
    return this.prisma.leakReport.update({ where: { id }, data: { ...dto, handledBy } });
  }
}
