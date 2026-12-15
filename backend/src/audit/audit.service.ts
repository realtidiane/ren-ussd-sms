import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';
import { Page, skipTake, PageQuery } from '../common/pagination';

export interface AuditEntry {
  userId?: string | null;
  userEmail?: string | null;
  action: string;
  entity?: string;
  entityId?: string;
  result?: 'SUCCESS' | 'FAILURE';
  ip?: string;
  details?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  /** Ne lève jamais : la journalisation ne doit pas faire échouer l'opération métier. */
  async log(e: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          userId: e.userId ?? null,
          userEmail: e.userEmail ?? null,
          action: e.action,
          entity: e.entity,
          entityId: e.entityId,
          result: e.result ?? 'SUCCESS',
          ip: e.ip,
          details: e.details,
        },
      });
    } catch (err) {
      this.logger.error(`Audit impossible (${e.action}): ${(err as Error).message}`);
    }
  }

  async list(q: PageQuery & { action?: string; result?: string; from?: string; to?: string }): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = skipTake(q);
    const where: Prisma.AuditLogWhereInput = {};
    if (q.action) where.action = { contains: q.action, mode: 'insensitive' };
    if (q.result) where.result = q.result;
    if (q.search) {
      where.OR = [
        { userEmail: { contains: q.search, mode: 'insensitive' } },
        { action: { contains: q.search, mode: 'insensitive' } },
        { entityId: { contains: q.search, mode: 'insensitive' } },
        { ip: { contains: q.search } },
      ];
    }
    if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { data, total, page, pageSize };
  }
}
