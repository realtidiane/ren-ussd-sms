import { Injectable } from '@nestjs/common';
import { RedisService } from '../common/redis.service';

export type SimOutcome = 'SUCCESS' | 'FAILURE';
export type SimApiMode = 'NORMAL' | 'TIMEOUT' | 'UNAVAILABLE' | 'SLOW';
export type SimWebhookMode = 'NORMAL' | 'DELAYED' | 'DUPLICATE' | 'BEFORE_RESPONSE' | 'NONE';

export interface SimConfig {
  outcome: SimOutcome; // résultat que le fournisseur appliquera aux prochains paiements
  api: SimApiMode; // comportement de l'API (réponse à la création)
  webhook: SimWebhookMode; // comportement de l'envoi du webhook
  apiDelayMs: number; // délai pour SLOW / durée de blocage pour TIMEOUT
  webhookDelayMs: number; // délai pour DELAYED (et 2e envoi pour DUPLICATE)
  settleDelayMs: number | null; // délai de traitement côté opérateur (null = valeur par défaut .env)
}

export const DEFAULT_SIM_CONFIG: SimConfig = {
  outcome: 'SUCCESS',
  api: 'NORMAL',
  webhook: 'NORMAL',
  apiDelayMs: 2000,
  webhookDelayMs: 3000,
  settleDelayMs: null,
};

const KEY = 'sim:config';

@Injectable()
export class SimConfigService {
  constructor(private readonly redis: RedisService) {}

  async get(): Promise<SimConfig> {
    const stored = await this.redis.getJson<Partial<SimConfig>>(KEY);
    return { ...DEFAULT_SIM_CONFIG, ...(stored ?? {}) };
  }

  /** ttlSeconds : scénario temporaire (retour automatique au mode normal). */
  async set(patch: Partial<SimConfig>, ttlSeconds?: number): Promise<SimConfig> {
    const next = { ...(await this.get()), ...patch };
    await this.redis.setJson(KEY, next, ttlSeconds);
    return next;
  }

  async reset(): Promise<SimConfig> {
    await this.redis.del(KEY);
    return { ...DEFAULT_SIM_CONFIG };
  }
}
