import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '../.env')], quiet: true });

const num = (key: string, def: number): number => {
  const v = process.env[key];
  return v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : def;
};

const secret = (key: string): string => {
  const v = process.env[key];
  if (!v) throw new Error(`Variable d'environnement obligatoire manquante : ${key} (voir .env.example)`);
  return v;
};

/** Lecture paresseuse : les tests peuvent modifier process.env avant/pendant l'exécution. */
export const cfg = {
  get env() { return process.env.NODE_ENV ?? 'development'; },
  get isProd() { return (process.env.NODE_ENV ?? 'development') === 'production'; },
  get port() { return num('PORT', 3000); },
  get databaseUrl() { return secret('DATABASE_URL'); },
  get redisUrl() { return process.env.REDIS_URL ?? 'redis://localhost:6379'; },
  get jwtSecret() { return secret('JWT_SECRET'); },
  get jwtExpiresIn() { return process.env.JWT_EXPIRES_IN ?? '8h'; },
  get webhookSecret() { return secret('WEBHOOK_SECRET'); },
  get providerApiKey() { return secret('PROVIDER_API_KEY'); },
  get ussdGatewayKey() { return secret('USSD_GATEWAY_KEY'); },
  get providerBaseUrl() { return process.env.PROVIDER_BASE_URL ?? `http://127.0.0.1:${num('PORT', 3000)}/api/provider`; },
  get publicBaseUrl() { return process.env.PUBLIC_BASE_URL ?? `http://127.0.0.1:${num('PORT', 3000)}`; },
  /** Réglage Express « trust proxy » : vide = aucun proxy de confiance (X-Forwarded-For ignoré). */
  get trustProxy(): boolean | number | string {
    const v = (process.env.TRUST_PROXY ?? '').trim();
    if (v === '' || v === 'false') return false;
    if (v === 'true') return true;
    return /^\d+$/.test(v) ? Number(v) : v;
  },
  get corsOrigins() { return (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:8088,http://127.0.0.1:8088').split(',').map((s) => s.trim()).filter(Boolean); },
  get ussdSessionTtl() { return num('USSD_SESSION_TTL_SECONDS', 120); },
  get ussdPaymentWaitMs() { return num('USSD_PAYMENT_WAIT_MS', 800); },
  get providerTimeoutMs() { return num('PROVIDER_TIMEOUT_MS', 3000); },
  get providerSettleDelayMs() { return num('PROVIDER_SETTLE_DELAY_MS', 400); },
  get paymentVerifyAfterMs() { return num('PAYMENT_VERIFY_AFTER_MS', 20_000); },
  get paymentExpiryMs() { return num('PAYMENT_EXPIRY_MS', 15 * 60_000); },
  get reconciliationStaleMs() { return num('RECONCILIATION_STALE_MS', 15 * 60_000); },
  get webhookToleranceSeconds() { return num('WEBHOOK_TOLERANCE_SECONDS', 900); },
  get throttleLimit() { return num('THROTTLE_LIMIT', 600); },
  get jobsEnabled() { return process.env.DISABLE_JOBS !== 'true'; },
};
