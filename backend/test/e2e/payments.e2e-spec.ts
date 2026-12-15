/**
 * Scénarios obligatoires 1 à 7 (cahier des charges §18) : paiement normal, webhook en double,
 * coupure de session, fournisseur indisponible, webhook avant réponse, rejeu, webhook tardif.
 * Exécutés contre PostgreSQL + Redis réels et un vrai serveur HTTP (fournisseur simulé inclus).
 */
import { bearer, bootApp, Ctx, http, login, makeInvoice, makeSubscriber, postWebhook, resetState, ussd, ussdFlow, waitFor } from '../helpers';

let ctx: Ctx;
let supervisor: string;

const PAY_SUCCESS = 'Paiement effectué avec succès';
const PAY_FAILED = "n'a pas abouti";

beforeAll(async () => {
  ctx = await bootApp();
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetState(ctx);
  supervisor = await login(ctx, 'superviseur@ren.sn');
  process.env.PAYMENT_EXPIRY_MS = '900000';
});

const counts = async (invoiceId: string) => ({
  payments: await ctx.prisma.payment.count({ where: { invoiceId } }),
  success: await ctx.prisma.payment.count({ where: { invoiceId, status: 'SUCCESS' } }),
  sms: await ctx.prisma.smsNotification.count({ where: { payment: { invoiceId }, type: 'RECEIPT' } }),
});

describe('Test 1 - Paiement normal (USSD, 5 écrans)', () => {
  it('consulte, choisit Wave, confirme : 1 paiement SUCCESS, facture payée, 1 SMS', async () => {
    const sub = await makeSubscriber(ctx, { number: 'REN901', firstName: 'Tidiane' });
    const inv = await makeInvoice(ctx, sub.id, { amount: 15000 });

    const t0 = Date.now();
    const s = await ussdFlow(ctx, 'sess-t1', sub.phone, ['*123#', '2', 'REN901', '1', '1', '2']);
    const elapsed = Date.now() - t0;

    // Écrans du parcours de paiement (hors menu principal) : identification, consultation, confirmation, mode, résultat
    const screens = s.slice(1).map((x) => x.paymentScreen);
    expect(screens).toEqual([1, 2, 3, 4, 5]);
    expect(s.slice(1)).toHaveLength(5); // <= 5 écrans
    expect(s[2].message).toContain('Tidiane');
    expect(s[2].message).toContain('15 000 FCFA');
    expect(s[3].message).toContain('Vous êtes sur le point de payer');
    expect(s[4].message).toContain('Wave (simulation)');
    expect(s[5].end).toBe(true);
    expect(s[5].message).toContain(PAY_SUCCESS);
    expect(s[5].message).toMatch(/REN-\d{4}-\d{5}/);
    expect(elapsed).toBeLessThan(60_000);

    const c = await counts(inv.id);
    expect(c).toMatchObject({ payments: 1, success: 1, sms: 1 });
    const payment = await ctx.prisma.payment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    expect(payment).toMatchObject({ status: 'SUCCESS', operator: 'WAVE', amount: 15000, source: 'USSD' });
    expect(payment.idempotencyKey).toMatch(/^REN-PAYMENT-\d{4}-\d{6}$/);
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PAID');
    const sms = await ctx.prisma.smsNotification.findFirstOrThrow({ where: { paymentId: payment.id } });
    expect(sms.status).toBe('SENT');
    expect(sms.content).toContain('Bonjour Tidiane');
    expect(sms.content).toContain('15 000 FCFA');
    expect(sms.content).toContain(payment.reference);
  });

  it('une facture déjà payée ne peut pas être payée une seconde fois (USSD et API)', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    await ussdFlow(ctx, 'sess-t1b', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    const again = await ussdFlow(ctx, 'sess-t1c', sub.phone, ['*123#', '2', sub.number]);
    expect(again[2].end).toBe(true);
    expect(again[2].message).toContain("aucune facture à payer");
    const api = await http(ctx).post('/api/payments').set(bearer(supervisor)).send({ invoiceId: inv.id, operator: 'WAVE', phone: sub.phone });
    expect(api.status).toBe(409);
    expect(api.body.code).toBe('INVOICE_ALREADY_PAID');
    expect((await counts(inv.id)).success).toBe(1);
  });
});

describe('Test 2 - Webhook reçu deux fois', () => {
  it('un seul paiement, une seule confirmation, un seul SMS', async () => {
    await ctx.sim.set({ webhook: 'DUPLICATE', webhookDelayMs: 300 });
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const s = await ussdFlow(ctx, 'sess-t2', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    expect(s[5].message).toContain(PAY_SUCCESS);

    const payment = await ctx.prisma.payment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    const tx = await waitFor(async () => {
      const t = await ctx.prisma.providerTransaction.findFirstOrThrow({ where: { merchantRef: payment.reference } });
      return t.webhookCount >= 2 ? t : null; // le fournisseur a bien livré DEUX webhooks identiques
    });
    expect(tx.webhookCount).toBeGreaterThanOrEqual(2);

    // Rejeux manuels supplémentaires du MÊME événement signé
    const evt = { eventId: `evt_${tx.txId}`, transactionId: tx.txId, paymentReference: payment.reference, status: 'SUCCESS', amount: 15000, timestamp: new Date().toISOString() };
    const r1 = await postWebhook(ctx, evt);
    const r2 = await postWebhook(ctx, evt);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(r1.body.duplicate).toBe(true);
    expect(r2.body.duplicate).toBe(true);

    expect(await ctx.prisma.payment.count({ where: { invoiceId: inv.id } })).toBe(1);
    expect(await ctx.prisma.paymentEvent.count({ where: { providerEventId: evt.eventId } })).toBe(1);
    expect(await ctx.prisma.paymentEvent.count({ where: { paymentId: payment.id, toStatus: 'SUCCESS', outcome: 'APPLIED' } })).toBe(1);
    expect(await ctx.prisma.smsNotification.count({ where: { paymentId: payment.id } })).toBe(1);
  });

  it('une transition illégale (SUCCESS -> FAILED) est ignorée : un paiement réussi ne redevient jamais FAILED', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    await ussdFlow(ctx, 'sess-t2b', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    const payment = await ctx.prisma.payment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    const evt = { eventId: 'evt_other_failure', transactionId: payment.providerTxId!, paymentReference: payment.reference, status: 'FAILED', amount: 15000, timestamp: new Date().toISOString() };
    const r = await postWebhook(ctx, evt);
    expect(r.status).toBe(200);
    expect(r.body.outcome).toBe('ILLEGAL_TRANSITION');
    expect((await ctx.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('SUCCESS');
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PAID');
    expect(await ctx.prisma.smsNotification.count({ where: { paymentId: payment.id, type: 'FAILURE' } })).toBe(0);
  });
});

describe('Test 3 - Coupure de session USSD', () => {
  it('session perdue avant confirmation : aucun paiement, reprise proposée, un seul paiement au final', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    await ussdFlow(ctx, 'sess-t3a', sub.phone, ['*123#', '2', sub.number, '1', '1']); // écran du mode de paiement (clé d'idempotence déjà figée)
    await ctx.redis.del('ussd:session:sess-t3a'); // coupure : la session expire dans Redis

    const expired = await ussd(ctx, 'sess-t3a', sub.phone, '1');
    expect(expired.end).toBe(true);
    expect(expired.message).toContain('Session expirée');
    expect(await ctx.prisma.payment.count({ where: { invoiceId: inv.id } })).toBe(0); // rien n'a été débité

    const dial = await ussd(ctx, 'sess-t3b', sub.phone, '*123#');
    expect(dial.state).toBe('RESUME');
    const resumed = await ussd(ctx, 'sess-t3b', sub.phone, '1');
    expect(resumed.state).toBe('OPERATOR'); // restauration au bon écran
    const done = await ussd(ctx, 'sess-t3b', sub.phone, '3'); // Free Money
    expect(done.message).toContain(PAY_SUCCESS);
    expect((await counts(inv.id))).toMatchObject({ payments: 1, success: 1, sms: 1 });
  });

  it('réponse finale perdue : le rejeu renvoie le même écran et ne débite pas deux fois ; le statut reste consultable', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const flow = await ussdFlow(ctx, 'sess-t3c', sub.phone, ['*123#', '2', sub.number, '1', '1', '2']);
    const finalMsg = flow[5].message;

    const replay = await ussd(ctx, 'sess-t3c', sub.phone, '2'); // la passerelle rejoue la dernière saisie
    expect(replay.message).toBe(finalMsg);
    // Nouvelle tentative dans une autre session : aucune facture à payer
    const retry = await ussdFlow(ctx, 'sess-t3d', sub.phone, ['*123#', '2', sub.number]);
    expect(retry[2].message).toContain('aucune facture');
    // Historique : statut vérifiable
    const hist = await ussdFlow(ctx, 'sess-t3e', sub.phone, ['*123#', '3', sub.number]);
    expect(hist[2].message).toContain('Payé');
    expect((await counts(inv.id))).toMatchObject({ payments: 1, success: 1, sms: 1 });
  });

  it('coupure PENDANT le paiement (fournisseur lent) : l’état est conservé et finit SUCCESS sans second débit', async () => {
    await ctx.sim.set({ api: 'TIMEOUT', apiDelayMs: 2500 }); // le fournisseur répond trop tard (client : 800 ms)
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const flow = await ussdFlow(ctx, 'sess-t3f', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    expect(flow[5].end).toBe(true); // l'utilisateur voit un message final, quel qu'il soit (succès ou « en cours »)

    const payment = await ctx.prisma.payment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    // Redial immédiat : toute tentative de repayer est refusée tant que le paiement existe
    const redial = await ussdFlow(ctx, 'sess-t3g', sub.phone, ['*123#', '2', sub.number]);
    expect(redial[2].end).toBe(true);
    expect(redial[2].message).toMatch(/déjà en cours|déjà payée|aucune facture/);
    const final = await waitFor(async () => {
      const st = await ctx.payments.status(payment.id); // revérification auprès du fournisseur
      return st.status === 'SUCCESS' ? st : null;
    });
    expect(final.status).toBe('SUCCESS');
    expect(await counts(inv.id)).toMatchObject({ payments: 1, success: 1, sms: 1 });
  });
});

describe('Test 4 - Fournisseur indisponible / en échec', () => {
  it('indisponible : paiement PENDING (jamais de faux succès), message adapté, puis EXPIRED après vérification', async () => {
    await ctx.sim.set({ api: 'UNAVAILABLE' });
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const flow = await ussdFlow(ctx, 'sess-t4a', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    expect(flow[5].message).toContain('en cours de vérification');
    expect(flow[5].message).not.toContain(PAY_SUCCESS);

    const p = await ctx.prisma.payment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    expect(p.status).toBe('PENDING');
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PENDING');
    expect(await ctx.prisma.smsNotification.count({ where: { paymentId: p.id } })).toBe(0);
    expect(await ctx.prisma.providerTransaction.count()).toBe(0);

    // Le fournisseur revient, ne connaît aucune transaction : après le délai d'expiration -> EXPIRED (pas SUCCESS)
    await ctx.sim.reset();
    process.env.PAYMENT_EXPIRY_MS = '1';
    await new Promise((r) => setTimeout(r, 20));
    const verified = await ctx.payments.verifyAndApply(p.id, 'TEST');
    expect(verified.status).toBe('EXPIRED');
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PENDING');

    // L'abonné peut réessayer : un seul paiement SUCCESS au final
    process.env.PAYMENT_EXPIRY_MS = '900000';
    const retry = await ussdFlow(ctx, 'sess-t4b', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    expect(retry[5].message).toContain(PAY_SUCCESS);
    expect(await ctx.prisma.payment.count({ where: { invoiceId: inv.id, status: 'SUCCESS' } })).toBe(1);
  });

  it('échec du paiement : message d’échec, SMS d’échec unique, facture inchangée, nouvel essai possible', async () => {
    await ctx.sim.set({ outcome: 'FAILURE' });
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const flow = await ussdFlow(ctx, 'sess-t4c', sub.phone, ['*123#', '2', sub.number, '1', '1', '3']);
    expect(flow[5].message).toContain(PAY_FAILED);
    expect(flow[5].message).toContain("Aucun paiement n'a été confirmé");
    const p = await ctx.prisma.payment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    expect(p.status).toBe('FAILED');
    expect(await ctx.prisma.smsNotification.count({ where: { paymentId: p.id, type: 'FAILURE' } })).toBe(1);
    expect(await ctx.prisma.smsNotification.count({ where: { paymentId: p.id, type: 'RECEIPT' } })).toBe(0);
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PENDING');

    await ctx.sim.reset();
    const retry = await ussdFlow(ctx, 'sess-t4d', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    expect(retry[5].message).toContain(PAY_SUCCESS);
  });
});

describe('Test 5 - Webhook reçu avant la réponse initiale', () => {
  it('transaction identifiée, événement traité une fois, aucun état incohérent', async () => {
    await ctx.sim.set({ webhook: 'BEFORE_RESPONSE' });
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const res = await http(ctx).post('/api/payments').set(bearer(supervisor)).send({ invoiceId: inv.id, operator: 'ORANGE_MONEY', phone: sub.phone });
    expect(res.status).toBe(201);
    // Dès le retour de l'API : le webhook (arrivé avant la réponse du fournisseur) a déjà fait passer le paiement à SUCCESS
    const p = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(p.status).toBe('SUCCESS');
    const tx = await ctx.prisma.providerTransaction.findFirstOrThrow({ where: { merchantRef: p.reference } });
    expect(p.providerTxId).toBe(tx.txId);
    expect(await ctx.prisma.paymentEvent.count({ where: { paymentId: p.id, type: 'WEBHOOK' } })).toBe(1);
    expect(await ctx.prisma.paymentEvent.count({ where: { paymentId: p.id, toStatus: 'SUCCESS', outcome: 'APPLIED' } })).toBe(1);
    expect(await ctx.prisma.paymentEvent.count({ where: { paymentId: p.id, type: 'PROVIDER_CALL', outcome: 'ACCEPTED' } })).toBe(1);
    expect((await counts(inv.id))).toMatchObject({ payments: 1, success: 1, sms: 1 });
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PAID');
  });
});

describe('Test 6 - Paiement rejoué (même clé d’idempotence)', () => {
  it('séquentiel : 201 puis 200 (rejeu), une seule transaction', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const key = 'REN-PAYMENT-2026-777001';
    const body = { invoiceId: inv.id, operator: 'WAVE', phone: sub.phone };
    const a = await http(ctx).post('/api/payments').set(bearer(supervisor)).set('Idempotency-Key', key).send(body);
    const b = await http(ctx).post('/api/payments').set(bearer(supervisor)).set('Idempotency-Key', key).send(body);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.replayed).toBe(true);
    expect(b.body.id).toBe(a.body.id);
    expect(await ctx.prisma.payment.count({ where: { invoiceId: inv.id } })).toBe(1);
    await waitFor(async () => (await ctx.prisma.payment.findUniqueOrThrow({ where: { id: a.body.id } })).status === 'SUCCESS');
    expect(await ctx.prisma.providerTransaction.count()).toBe(1); // un seul appel fournisseur, donc un seul débit
  });

  it('même clé avec une requête différente : 422', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const key = 'REN-PAYMENT-2026-777002';
    await http(ctx).post('/api/payments').set(bearer(supervisor)).set('Idempotency-Key', key).send({ invoiceId: inv.id, operator: 'WAVE', phone: sub.phone });
    const other = await http(ctx).post('/api/payments').set(bearer(supervisor)).set('Idempotency-Key', key).send({ invoiceId: inv.id, operator: 'FREE_MONEY', phone: sub.phone });
    expect(other.status).toBe(422);
    expect(other.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('10 requêtes concurrentes avec la même clé : 1 paiement ; avec 10 clés différentes : 1 seul gagnant', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const body = { invoiceId: inv.id, operator: 'WAVE', phone: sub.phone };
    const same = await Promise.all(
      Array.from({ length: 10 }, () => http(ctx).post('/api/payments').set(bearer(supervisor)).set('Idempotency-Key', 'REN-PAYMENT-2026-777003').send(body)),
    );
    expect(same.filter((r) => r.status === 201)).toHaveLength(1);
    expect(same.filter((r) => r.status === 200)).toHaveLength(9);
    expect(new Set(same.map((r) => r.body.id)).size).toBe(1);

    const sub2 = await makeSubscriber(ctx);
    const inv2 = await makeInvoice(ctx, sub2.id);
    const diff = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        http(ctx).post('/api/payments').set(bearer(supervisor)).set('Idempotency-Key', `REN-PAYMENT-2026-8000${i}0`).send({ invoiceId: inv2.id, operator: 'WAVE', phone: sub2.phone }),
      ),
    );
    expect(diff.filter((r) => r.status === 201)).toHaveLength(1);
    expect(diff.filter((r) => r.status === 409)).toHaveLength(9);
    expect(await ctx.prisma.payment.count({ where: { invoiceId: inv2.id } })).toBe(1);
    await waitFor(async () => (await ctx.prisma.payment.count({ where: { invoiceId: inv2.id, status: 'SUCCESS' } })) === 1);
  });

  it('la base elle-même interdit un second paiement actif sur la facture (index UNIQUE partiel)', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const base = { invoiceId: inv.id, subscriberId: sub.id, amount: 15000, operator: 'WAVE' as const, phone: sub.phone };
    await ctx.prisma.payment.create({ data: { ...base, reference: 'REN-2030-00001', idempotencyKey: 'K-DB-0001', status: 'PENDING' } });
    await expect(ctx.prisma.payment.create({ data: { ...base, reference: 'REN-2030-00002', idempotencyKey: 'K-DB-0002', status: 'CREATED' } })).rejects.toMatchObject({ code: 'P2002' });
    await expect(ctx.prisma.payment.create({ data: { ...base, reference: 'REN-2030-00003', idempotencyKey: 'K-DB-0003', status: 'SUCCESS', confirmedAt: new Date() } })).rejects.toMatchObject({ code: 'P2002' });
    // un paiement FAILED/EXPIRED n'est pas "actif" : autorisé
    await ctx.prisma.payment.create({ data: { ...base, reference: 'REN-2030-00004', idempotencyKey: 'K-DB-0004', status: 'FAILED' } });
  });
});

describe('Test 7 - Webhook tardif', () => {
  it('webhook perdu puis livré après expiration : confirmation vérifiée, un seul SMS, pas de doublon', async () => {
    await ctx.sim.set({ webhook: 'NONE', settleDelayMs: 50 });
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const res = await http(ctx).post('/api/payments').set(bearer(supervisor)).send({ invoiceId: inv.id, operator: 'WAVE', phone: sub.phone });
    const id = res.body.id as string;
    const p0 = await ctx.prisma.payment.findUniqueOrThrow({ where: { id } });
    expect(p0.status).toBe('PENDING'); // aucun webhook reçu : rien n'est confirmé

    // REN abandonne (expiration) AVANT l'arrivée du webhook
    await ctx.payments.transition(id, 'EXPIRED', { source: 'TEST', reason: 'TIMEOUT' });
    const tx = await waitFor(async () => {
      const t = await ctx.prisma.providerTransaction.findFirstOrThrow({ where: { merchantRef: p0.reference } });
      return t.status === 'SUCCESS' ? t : null;
    });
    expect(await ctx.prisma.smsNotification.count({ where: { paymentId: id } })).toBe(0);

    // Le webhook tardif arrive enfin (2 fois)
    const first = await ctx.provider.replayWebhook(tx.txId, { times: 1 });
    expect(first.delivered).toBe(1);
    const p1 = await ctx.prisma.payment.findUniqueOrThrow({ where: { id } });
    expect(p1.status).toBe('SUCCESS'); // EXPIRED -> SUCCESS : seule sortie autorisée d'EXPIRED, après vérification fournisseur
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PAID');
    await ctx.provider.replayWebhook(tx.txId, { times: 2 });
    expect(await ctx.prisma.smsNotification.count({ where: { paymentId: id, type: 'RECEIPT' } })).toBe(1);
    expect(await ctx.prisma.paymentEvent.count({ where: { paymentId: id, toStatus: 'SUCCESS', outcome: 'APPLIED' } })).toBe(1);
  });

  it('webhook "succès" tardif NON confirmé par le fournisseur : ignoré (aucun faux succès)', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const p = await ctx.prisma.payment.create({
      data: { reference: 'REN-2030-09991', idempotencyKey: 'K-LATE-0001', invoiceId: inv.id, subscriberId: sub.id, amount: 15000, operator: 'WAVE', phone: sub.phone, status: 'EXPIRED' },
    });
    const r = await postWebhook(ctx, { eventId: 'evt_forged_late', transactionId: 'MM-UNKNOWN', paymentReference: p.reference, status: 'SUCCESS', amount: 15000, timestamp: new Date().toISOString() });
    expect(r.status).toBe(200);
    expect(r.body.outcome).toBe('LATE_UNCONFIRMED');
    expect((await ctx.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('EXPIRED');
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PENDING');
  });

  it('webhook perdu : la vérification auprès du fournisseur retrouve le succès (USSD) sans doublon', async () => {
    await ctx.sim.set({ webhook: 'NONE' });
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    const flow = await ussdFlow(ctx, 'sess-t7', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']);
    expect(flow[5].message).toContain(PAY_SUCCESS); // statut récupéré auprès du fournisseur, pas du webhook
    expect(await counts(inv.id)).toMatchObject({ payments: 1, success: 1, sms: 1 });
  });
});
