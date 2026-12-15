/**
 * Constats de la revue de code (décembre 2026).
 * Chaque test décrit le comportement ATTENDU : il échoue tant que le constat n'est pas corrigé.
 */
import { InvoicesService } from '../../src/invoices/invoices.service';
import { ReconciliationService } from '../../src/reconciliation/reconciliation.service';
import { bearer, bootApp, Ctx, http, login, makeInvoice, makeSubscriber, resetState, waitFor } from '../helpers';

let ctx: Ctx;

beforeAll(async () => {
  ctx = await bootApp();
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetState(ctx);
  await ctx.sim.reset();
});

describe('Constat 2 : les sessions ouvertes survivent à la désactivation ou au changement de rôle', () => {
  it('un agent désactivé perd l’accès immédiatement, pas 8 h plus tard', async () => {
    const admin = await login(ctx, 'admin@ren.sn');
    const agent = await login(ctx, 'agent@ren.sn');
    const u = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'agent@ren.sn' } });

    expect((await http(ctx).get('/api/payments').set(bearer(agent))).status).toBe(200);
    expect((await http(ctx).patch(`/api/users/${u.id}`).set(bearer(admin)).send({ active: false })).status).toBe(200);
    expect((await http(ctx).get('/api/payments').set(bearer(agent))).status).toBe(401);
  });

  it('un superviseur rétrogradé en agent perd ses droits de superviseur immédiatement', async () => {
    const admin = await login(ctx, 'admin@ren.sn');
    const sup = await login(ctx, 'superviseur@ren.sn');
    const u = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'superviseur@ren.sn' } });

    expect((await http(ctx).patch(`/api/users/${u.id}`).set(bearer(admin)).send({ role: 'AGENT' })).status).toBe(200);
    const r = await http(ctx).post('/api/simulator/failure-mode').set(bearer(sup)).send({ preset: 'FAILURE' });
    expect([401, 403]).toContain(r.status);
  });
});

describe('Constat 3 : paiement bloqué en attente quand le montant du fournisseur diffère', () => {
  it('l’écart est journalisé une fois, puis le paiement expire et la facture redevient payable', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id, { amount: 15000 });
    const old = new Date(Date.now() - 16 * 60_000); // au-delà de PAYMENT_EXPIRY_MS (15 min)
    const p = await ctx.prisma.payment.create({
      data: { reference: 'REN-REVUE-3', idempotencyKey: 'K-REVUE-3', invoiceId: inv.id, subscriberId: sub.id, amount: 15000, operator: 'WAVE', phone: sub.phone, status: 'PENDING', createdAt: old },
    });
    await ctx.prisma.providerTransaction.create({
      data: { txId: 'MM-REVUE-3', merchantRef: 'REN-REVUE-3', operator: 'WAVE', amount: 14000, phone: sub.phone, status: 'SUCCESS', settledAt: new Date() },
    });

    // Deux passages du balayeur (toutes les 30 s en production).
    await ctx.payments.verifyAndApply(p.id, 'SWEEPER');
    await ctx.payments.verifyAndApply(p.id, 'SWEEPER');

    const mismatches = await ctx.prisma.paymentEvent.count({ where: { paymentId: p.id, outcome: 'AMOUNT_MISMATCH' } });
    expect(mismatches).toBe(1);
    const after = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.status).toBe('EXPIRED');
    expect(after.failureReason).toBe('AMOUNT_MISMATCH');

    // La facture n'est plus bloquée, et l'écart reste visible au rapprochement pour le remboursement.
    expect(await ctx.payments.activeForInvoice(inv.id)).toBeNull();
    const run = await ctx.app.get(ReconciliationService).run(old.toISOString().slice(0, 10));
    expect(run.discrepancies.filter((d) => d.reference === 'REN-REVUE-3').map((d) => d.type).sort()).toEqual(['AMOUNT_MISMATCH', 'STATUS_MISMATCH']);
  });
});

describe('Constat 4 : annulation de facture en concurrence avec un paiement', () => {
  it('une facture ne peut pas être annulée pendant qu’un paiement démarre', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id, { amount: 15000 });
    const invoices = ctx.app.get(InvoicesService);
    const realGet = invoices.get.bind(invoices);
    let paymentId = '';

    // Entrelacement : l'annulation a lu la facture (aucun paiement), puis un paiement USSD démarre.
    jest.spyOn(invoices, 'get').mockImplementationOnce(async (id: string) => {
      const seen = await realGet(id);
      const { payment } = await ctx.payments.initiate({ invoiceId: inv.id, operator: 'WAVE', phone: sub.phone, source: 'USSD' });
      paymentId = payment.id;
      return seen;
    });

    const sup = await login(ctx, 'superviseur@ren.sn');
    const r = await http(ctx).patch(`/api/invoices/${inv.id}/cancel`).set(bearer(sup));
    expect(r.status).toBe(409);

    const paid = await waitFor(async () => {
      const p = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      return p.status === 'SUCCESS' ? p : null;
    });
    expect(paid.status).toBe('SUCCESS');
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PAID');
  });
});

describe('Constat 5 : adresse IP du journal d’audit', () => {
  it('un client ne choisit pas l’adresse IP enregistrée dans le journal d’audit', async () => {
    const r = await http(ctx).post('/api/auth/login').set('X-Forwarded-For', '203.0.113.66').send({ email: 'agent@ren.sn', password: 'mauvais-mot-de-passe' });
    expect(r.status).toBe(401);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'LOGIN', result: 'FAILURE' } });
    expect(log.ip).not.toBe('203.0.113.66');
  });

  it('derrière un proxy déclaré (TRUST_PROXY=1), l’adresse retenue est celle ajoutée par le proxy', async () => {
    const saved = { trust: process.env.TRUST_PROXY, provider: process.env.PROVIDER_BASE_URL, pub: process.env.PUBLIC_BASE_URL };
    process.env.TRUST_PROXY = '1';
    const behindProxy = await bootApp();
    try {
      // Le client écrit 203.0.113.66 ; nginx ajoute l'adresse réelle qu'il voit (198.51.100.7).
      const r = await http(behindProxy).post('/api/auth/login').set('X-Forwarded-For', '203.0.113.66, 198.51.100.7').send({ email: 'agent@ren.sn', password: 'mauvais-mot-de-passe' });
      expect(r.status).toBe(401);
      const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'LOGIN', result: 'FAILURE' } });
      expect(log.ip).toBe('198.51.100.7');
    } finally {
      await behindProxy.app.close();
      process.env.TRUST_PROXY = saved.trust ?? '';
      process.env.PROVIDER_BASE_URL = saved.provider;
      process.env.PUBLIC_BASE_URL = saved.pub;
    }
  });
});

describe('Garde-fou ajouté : un administrateur ne peut pas se désactiver ni se retirer son rôle', () => {
  it('refuse la modification de son propre compte', async () => {
    const admin = await login(ctx, 'admin@ren.sn');
    const me = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'admin@ren.sn' } });
    expect((await http(ctx).patch(`/api/users/${me.id}`).set(bearer(admin)).send({ active: false })).status).toBe(400);
    expect((await http(ctx).patch(`/api/users/${me.id}`).set(bearer(admin)).send({ role: 'AGENT' })).status).toBe(400);
    expect((await http(ctx).get('/api/users').set(bearer(admin))).status).toBe(200);
  });
});

describe('Vérification (déjà correct) : confirmation tardive après expiration', () => {
  it('un second débit confirmé après expiration est refusé par la base et signalé CRITIQUE au rapprochement', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id, { amount: 15000 });
    // 1er paiement : le fournisseur ne répond pas (aucun règlement), REN le fait expirer.
    const p1 = await ctx.prisma.payment.create({
      data: { reference: 'REN-REVUE-L1', idempotencyKey: 'K-REVUE-L1', invoiceId: inv.id, subscriberId: sub.id, amount: 15000, operator: 'WAVE', phone: sub.phone, status: 'EXPIRED', failureReason: 'STILL_PENDING_AT_PROVIDER' },
    });
    await ctx.prisma.providerTransaction.create({
      data: { txId: 'MM-REVUE-L1', merchantRef: 'REN-REVUE-L1', operator: 'WAVE', amount: 15000, phone: sub.phone, status: 'PENDING', callbackUrl: `${ctx.baseUrl}/api/webhooks/mobile-money` },
    });
    // 2e paiement : réussit et solde la facture.
    const { payment: p2 } = await ctx.payments.initiate({ invoiceId: inv.id, operator: 'WAVE', phone: sub.phone, source: 'USSD' });
    await waitFor(async () => (await ctx.prisma.payment.findUniqueOrThrow({ where: { id: p2.id } })).status === 'SUCCESS');

    // Le 1er débit aboutit finalement chez le fournisseur : double débit.
    await ctx.provider.confirm('MM-REVUE-L1');
    await waitFor(async () => (await ctx.prisma.paymentEvent.count({ where: { paymentId: p1.id, outcome: 'CONFLICT_DUPLICATE_PAYMENT' } })) > 0);
    expect((await ctx.prisma.payment.findUniqueOrThrow({ where: { id: p1.id } })).status).toBe('EXPIRED');

    const run = await ctx.app.get(ReconciliationService).run();
    const d = run.discrepancies.find((x) => x.reference === 'REN-REVUE-L1');
    expect(d).toMatchObject({ type: 'STATUS_MISMATCH', severity: 'CRITICAL' });
  });
});
