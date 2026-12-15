import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../common/prisma.service';
import { cfg } from '../common/config';
import { Lang } from '../i18n';
import { ResumeSnapshot, UssdSessionData } from './ussd.types';

const ENDED_GRACE_SECONDS = 60; // une session terminée reste lisible : rejeu d'une requête = même réponse
const RESUME_TTL_SECONDS = 600;

/** Sessions USSD dans Redis (TTL glissant) + miroir PostgreSQL pour l'audit. */
@Injectable()
export class UssdSessionStore {
  private readonly logger = new Logger(UssdSessionStore.name);
  constructor(private readonly redis: RedisService, private readonly prisma: PrismaService) {}

  private key = (id: string) => `ussd:session:${id}`;

  get(sessionId: string) {
    return this.redis.getJson<UssdSessionData>(this.key(sessionId));
  }

  async save(s: UssdSessionData): Promise<void> {
    await this.redis.setJson(this.key(s.sessionId), s, s.ended ? ENDED_GRACE_SECONDS : cfg.ussdSessionTtl);
    void this.mirror(s);
  }

  async getLang(phone: string): Promise<Lang | null> {
    return ((await this.redis.client.get(`ussd:lang:${phone}`)) as Lang | null) ?? null;
  }
  setLang(phone: string, lang: Lang) {
    return this.redis.client.set(`ussd:lang:${phone}`, lang);
  }

  getResume(phone: string) {
    return this.redis.getJson<ResumeSnapshot>(`ussd:resume:${phone}`);
  }
  saveResume(phone: string, snap: ResumeSnapshot) {
    return this.redis.setJson(`ussd:resume:${phone}`, snap, RESUME_TTL_SECONDS);
  }
  clearResume(phone: string) {
    return this.redis.del(`ussd:resume:${phone}`);
  }

  private async mirror(s: UssdSessionData): Promise<void> {
    try {
      const data = {
        phone: s.phone,
        state: s.state,
        language: s.lang,
        steps: s.steps,
        status: s.ended ? ('ENDED' as const) : ('ACTIVE' as const),
        endedAt: s.ended ? new Date() : null,
        data: {
          flow: s.flow ?? null,
          subscriberNumber: s.subscriberNumber ?? null,
          invoiceRef: s.invoiceRef ?? null,
          idemKey: s.idemKey ?? null,
        } as Prisma.InputJsonValue,
      };
      await this.prisma.ussdSession.upsert({ where: { sessionId: s.sessionId }, create: { sessionId: s.sessionId, startedAt: new Date(s.startedAt), ...data }, update: data });
    } catch (e) {
      this.logger.debug(`Miroir session ${s.sessionId}: ${(e as Error).message}`);
    }
  }

  async log(entry: { sessionId: string; phone: string; input: string; response: string; state: string; latencyMs: number }) {
    try {
      await this.prisma.ussdLog.create({ data: entry });
    } catch (e) {
      this.logger.debug(`Log USSD: ${(e as Error).message}`);
    }
  }

  /** Lecture : Redis (session vivante) puis PostgreSQL (historique). */
  async find(sessionId: string) {
    const live = await this.get(sessionId);
    if (live) return { source: 'redis', ttlSeconds: await this.redis.client.ttl(this.key(sessionId)), session: live };
    const row = await this.prisma.ussdSession.findUnique({ where: { sessionId } });
    return row ? { source: 'database', session: row } : null;
  }
}
