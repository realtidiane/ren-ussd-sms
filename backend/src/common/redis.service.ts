import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { cfg } from './config';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor() {
    this.client = new Redis(cfg.redisUrl, { maxRetriesPerRequest: 3, enableReadyCheck: true });
    this.client.on('error', (e) => this.logger.error(`Redis: ${e.message}`));
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async setJson(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    const raw = JSON.stringify(value);
    if (ttlSeconds) await this.client.set(key, raw, 'EX', ttlSeconds);
    else await this.client.set(key, raw);
  }

  async del(...keys: string[]) {
    if (keys.length) await this.client.del(...keys);
  }

  /** Verrou distribué simple (SET NX PX). Retourne un token si acquis. */
  async lock(key: string, ttlMs: number): Promise<string | null> {
    const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const ok = await this.client.set(`lock:${key}`, token, 'PX', ttlMs, 'NX');
    return ok === 'OK' ? token : null;
  }

  async unlock(key: string, token: string) {
    const script = `if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end`;
    await this.client.eval(script, 1, `lock:${key}`, token);
  }

  async onModuleDestroy() {
    await this.client.quit().catch(() => undefined);
  }
}
