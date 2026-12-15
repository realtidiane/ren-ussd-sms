/* Environnement des tests : base ren_test + Redis db 1, jobs planifiés désactivés, délais courts. */
import '../src/common/config'; // charge .env

const swapDb = (url: string) => url.replace(/\/ren(_test)?(\?|$)/, '/ren_test$2');
const swapRedisDb = (url: string) => url.replace(/\/\d+$/, '') + '/1';

process.env.DATABASE_URL = swapDb(process.env.DATABASE_URL ?? 'postgresql://ren:ren@localhost:5434/ren?schema=public');
process.env.REDIS_URL = swapRedisDb(process.env.REDIS_URL ?? 'redis://localhost:6379');
process.env.NODE_ENV = 'test';
process.env.DISABLE_JOBS = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-jwt-secret-with-at-least-32-characters!!';
process.env.WEBHOOK_SECRET = process.env.WEBHOOK_SECRET ?? 'test-webhook-secret';
process.env.PROVIDER_API_KEY = process.env.PROVIDER_API_KEY ?? 'test-provider-key';
process.env.USSD_GATEWAY_KEY = process.env.USSD_GATEWAY_KEY ?? 'test-gateway-key';
process.env.PROVIDER_SETTLE_DELAY_MS = '100';
process.env.PROVIDER_TIMEOUT_MS = '800';
process.env.USSD_PAYMENT_WAIT_MS = '3500';
process.env.THROTTLE_LIMIT = '100000';
process.env.SEED_DEMO_PASSWORD = '';
process.env.LOGIN_THROTTLE_LIMIT = '100000';
