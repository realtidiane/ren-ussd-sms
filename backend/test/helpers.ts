import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Language, Prisma } from '@prisma/client';
import { createHmac } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/common/prisma.service';
import { RedisService } from '../src/common/redis.service';
import { PaymentsService } from '../src/payments/payments.service';
import { ProviderService } from '../src/provider/provider.service';
import { SimConfigService } from '../src/provider/sim-config.service';
import { resetDatabase, seedAccounts } from '../src/seed/seed';

export interface Ctx {
  app: INestApplication;
  prisma: PrismaService;
  redis: RedisService;
  payments: PaymentsService;
  provider: ProviderService;
  sim: SimConfigService;
  baseUrl: string;
}

export async function bootApp(): Promise<Ctx> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true, logger: ['error'] });
  configureApp(app, { swagger: false });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const baseUrl = url.replace('[::1]', '127.0.0.1').replace('localhost', '127.0.0.1');
  // Le client du fournisseur et le fournisseur lui-même appellent le vrai serveur HTTP (comme en production).
  process.env.PROVIDER_BASE_URL = `${baseUrl}/api/provider`;
  process.env.PUBLIC_BASE_URL = baseUrl;
  return {
    app,
    prisma: app.get(PrismaService),
    redis: app.get(RedisService),
    payments: app.get(PaymentsService),
    provider: app.get(ProviderService),
    sim: app.get(SimConfigService),
    baseUrl,
  };
}

export async function resetState(ctx: Ctx) {
  await resetDatabase(ctx.prisma);
  await ctx.redis.client.flushdb();
  await seedAccounts(ctx.prisma);
}

export const http = (ctx: Ctx) => request(ctx.app.getHttpServer());

let counter = 900;
export async function makeSubscriber(ctx: Ctx, over: Partial<{ number: string; firstName: string; lastName: string; phone: string; language: Language }> = {}) {
  const n = ++counter;
  return ctx.prisma.subscriber.create({
    data: {
      number: over.number ?? `REN${n}`,
      firstName: over.firstName ?? 'Test',
      lastName: over.lastName ?? `Abonné${n}`,
      phone: over.phone ?? `+22177${String(9000000 + n).padStart(7, '0')}`,
      address: '1 Rue Test',
      neighborhood: 'Ndayane Centre',
      language: over.language ?? 'FR',
    },
  });
}

let invCounter = 0;
export async function makeInvoice(ctx: Ctx, subscriberId: string, over: Partial<{ amount: number; status: 'PENDING' | 'OVERDUE' | 'PAID'; period: string; dueInDays: number }> = {}) {
  const k = ++invCounter;
  const period = over.period ?? `2030-${String((k % 12) + 1).padStart(2, '0')}-${k}`;
  return ctx.prisma.invoice.create({
    data: {
      reference: `FAC-${period}-${subscriberId.slice(0, 6)}`,
      subscriberId,
      period,
      amount: over.amount ?? 15000,
      issuedAt: new Date(),
      dueDate: new Date(Date.now() + (over.dueInDays ?? 14) * 86_400_000),
      status: over.status ?? 'PENDING',
      paidAt: over.status === 'PAID' ? new Date() : null,
    },
  });
}

export async function ussd(ctx: Ctx, sessionId: string, phone: string, input: string) {
  const res = await http(ctx)
    .post('/api/ussd')
    .set('x-gateway-key', process.env.USSD_GATEWAY_KEY!)
    .send({ sessionId, phoneNumber: phone, input });
  expect(res.status).toBe(200);
  return res.body as { message: string; end: boolean; type: 'CON' | 'END'; state: string; paymentScreen: number; language: string };
}

/** Joue une suite de saisies dans une même session et retourne tous les écrans. */
export async function ussdFlow(ctx: Ctx, sessionId: string, phone: string, inputs: string[]) {
  const screens = [];
  for (const i of inputs) screens.push(await ussd(ctx, sessionId, phone, i));
  return screens;
}

export async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs = 8000, intervalMs = 60): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v as T;
    if (Date.now() - start > timeoutMs) throw new Error(`waitFor: délai dépassé (${timeoutMs} ms)`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export function signBody(body: object | string, secret = process.env.WEBHOOK_SECRET!, ts = Math.floor(Date.now() / 1000)) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const sig = createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
  return { raw, header: `t=${ts},v1=${sig}` };
}

export async function postWebhook(ctx: Ctx, body: object, opts: { secret?: string; ts?: number; header?: string } = {}) {
  const { raw, header } = signBody(body, opts.secret, opts.ts);
  return http(ctx).post('/api/webhooks/mobile-money').set('content-type', 'application/json').set('x-provider-signature', opts.header ?? header).send(raw);
}

export async function login(ctx: Ctx, email: string, password = 'Ren@2026-demo') {
  const res = await http(ctx).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

export type Json = Prisma.InputJsonValue;
