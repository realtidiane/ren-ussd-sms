/** Authentification, rôles/permissions, signatures de webhooks, validation, i18n wolof, signalements de fuite. */
import { bearer, bootApp, Ctx, http, login, makeInvoice, makeSubscriber, postWebhook, resetState, signBody, ussd, ussdFlow } from '../helpers';

let ctx: Ctx;

beforeAll(async () => {
  ctx = await bootApp();
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetState(ctx);
});

describe('Authentification et autorisations', () => {
  it('connexion, profil, déconnexion avec révocation immédiate de la session', async () => {
    const bad = await http(ctx).post('/api/auth/login').send({ email: 'agent@ren.sn', password: 'mauvais-mot-de-passe' });
    expect(bad.status).toBe(401);
    const token = await login(ctx, 'agent@ren.sn');
    const me = await http(ctx).get('/api/auth/me').set(bearer(token));
    expect(me.body).toMatchObject({ email: 'agent@ren.sn', role: 'AGENT' });
    expect((await http(ctx).post('/api/auth/logout').set(bearer(token))).status).toBe(200);
    expect((await http(ctx).get('/api/auth/me').set(bearer(token))).status).toBe(401); // jeton révoqué
    const audit = await ctx.prisma.auditLog.findMany({ where: { action: { in: ['LOGIN', 'LOGOUT'] } } });
    expect(audit.map((a) => `${a.action}:${a.result}`).sort()).toEqual(['LOGIN:FAILURE', 'LOGIN:SUCCESS', 'LOGOUT:SUCCESS']);
  });

  it('les mots de passe sont hachés (bcrypt), jamais stockés en clair', async () => {
    const u = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'admin@ren.sn' } });
    expect(u.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    expect(u.passwordHash).not.toContain('Ren@2026');
  });

  it('routes protégées : 401 sans jeton, 403 sans permission, 200 avec le bon rôle', async () => {
    expect((await http(ctx).get('/api/payments')).status).toBe(401);
    expect((await http(ctx).get('/api/payments').set('Authorization', 'Bearer forged.token.value')).status).toBe(401);
    const agent = await login(ctx, 'agent@ren.sn');
    const sup = await login(ctx, 'superviseur@ren.sn');
    const admin = await login(ctx, 'admin@ren.sn');
    expect((await http(ctx).get('/api/payments').set(bearer(agent))).status).toBe(200);
    expect((await http(ctx).post('/api/simulator/failure-mode').set(bearer(agent)).send({ preset: 'FAILURE' })).status).toBe(403);
    expect((await http(ctx).post('/api/simulator/failure-mode').set(bearer(sup)).send({ preset: 'FAILURE' })).status).toBe(200);
    expect((await http(ctx).get('/api/audit-logs').set(bearer(agent))).status).toBe(403);
    expect((await http(ctx).get('/api/audit-logs').set(bearer(sup))).status).toBe(200);
    expect((await http(ctx).get('/api/users').set(bearer(sup))).status).toBe(403);
    expect((await http(ctx).get('/api/users').set(bearer(admin))).status).toBe(200);
  });

  it('le journal d’audit enregistre les écritures (utilisateur, action, résultat, IP)', async () => {
    const sup = await login(ctx, 'superviseur@ren.sn');
    await http(ctx).post('/api/subscribers').set(bearer(sup)).send({ firstName: 'Journal', lastName: 'Audit', phone: '771234567', address: '1 rue test', neighborhood: 'Ndayane' });
    await new Promise((r) => setTimeout(r, 150));
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: { startsWith: 'POST /api/subscribers' } } });
    expect(log).toMatchObject({ userEmail: 'superviseur@ren.sn', result: 'SUCCESS' });
    expect(log?.ip).toBeTruthy();
  });

  it('validation stricte : champs inconnus refusés, injection SQL neutralisée', async () => {
    const sup = await login(ctx, 'superviseur@ren.sn');
    const r = await http(ctx).post('/api/subscribers').set(bearer(sup)).send({ firstName: 'A', lastName: 'B', phone: '771234567', address: 'xx', neighborhood: 'yy', isAdmin: true });
    expect(r.status).toBe(400);
    const inj = await http(ctx).get("/api/subscribers?search=' OR 1=1; DROP TABLE subscribers;--").set(bearer(sup));
    expect(inj.status).toBe(200);
    expect(inj.body.total).toBe(0);
    expect(await ctx.prisma.subscriber.count()).toBeGreaterThanOrEqual(0); // la table existe toujours
  });
});

describe('Sécurité des webhooks', () => {
  const evt = (over: object = {}) => ({ eventId: 'evt_sec_1', transactionId: 'MM-SEC', paymentReference: 'REN-SEC-1', status: 'SUCCESS', amount: 15000, timestamp: new Date().toISOString(), ...over });

  it('rejette : signature absente, falsifiée, corps modifié, horodatage périmé', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    await ctx.prisma.payment.create({ data: { reference: 'REN-SEC-1', idempotencyKey: 'K-SEC-1', invoiceId: inv.id, subscriberId: sub.id, amount: 15000, operator: 'WAVE', phone: sub.phone, status: 'PENDING' } });

    const raw = JSON.stringify(evt());
    expect((await http(ctx).post('/api/webhooks/mobile-money').set('content-type', 'application/json').send(raw)).status).toBe(401);
    expect((await postWebhook(ctx, evt(), { secret: 'mauvais-secret' })).status).toBe(401);
    const { header } = signBody(evt());
    const tampered = await http(ctx).post('/api/webhooks/mobile-money').set('content-type', 'application/json').set('x-provider-signature', header).send(JSON.stringify(evt({ amount: 1 })));
    expect(tampered.status).toBe(401);
    expect((await postWebhook(ctx, evt(), { ts: Math.floor(Date.now() / 1000) - 7200 })).status).toBe(401);
    expect((await ctx.prisma.payment.findFirstOrThrow({ where: { reference: 'REN-SEC-1' } })).status).toBe('PENDING'); // rien n'a bougé
  });

  it('transaction inconnue : 404 ; montant incohérent : 422 et paiement inchangé', async () => {
    const sub = await makeSubscriber(ctx);
    const inv = await makeInvoice(ctx, sub.id);
    await ctx.prisma.payment.create({ data: { reference: 'REN-SEC-1', idempotencyKey: 'K-SEC-1', invoiceId: inv.id, subscriberId: sub.id, amount: 15000, operator: 'WAVE', phone: sub.phone, status: 'PENDING' } });
    expect((await postWebhook(ctx, evt({ paymentReference: 'REN-INCONNU', eventId: 'evt_x' }))).status).toBe(404);
    const mismatch = await postWebhook(ctx, evt({ amount: 5 }));
    expect(mismatch.status).toBe(422);
    expect((await ctx.prisma.payment.findFirstOrThrow({ where: { reference: 'REN-SEC-1' } })).status).toBe('PENDING');
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PENDING');
  });

  it('l’API du fournisseur exige sa clé', async () => {
    expect((await http(ctx).post('/api/provider/transactions').send({})).status).toBe(401);
    expect((await http(ctx).get('/api/provider/statement').set('x-provider-key', 'faux')).status).toBe(401);
  });

  it('la passerelle USSD exige la clé passerelle ou un jeton agent', async () => {
    expect((await http(ctx).post('/api/ussd').send({ sessionId: 'abc', phoneNumber: '771234567', input: '' })).status).toBe(401);
    const agent = await login(ctx, 'agent@ren.sn');
    expect((await http(ctx).post('/api/ussd').set(bearer(agent)).send({ sessionId: 'abc', phoneNumber: '771234567', input: '' })).status).toBe(200);
  });
});

describe('USSD en wolof, historique et signalement de fuite', () => {
  it('changement de langue FR → WO persistant ; paiement et SMS en wolof', async () => {
    const sub = await makeSubscriber(ctx, { firstName: 'Awa' });
    const inv = await makeInvoice(ctx, sub.id, { amount: 12500 });
    const lang = await ussdFlow(ctx, 'sess-wo1', sub.phone, ['*123#', '5', '2']);
    expect(lang[0].message).toContain('Bienvenue à la REN');
    expect(lang[2].message).toContain('Làkk bi : Wolof');
    expect(lang[2].message).toContain('Dalal ak jàmm ci REN');
    expect(lang[2].language).toBe('WO');

    const pay = await ussdFlow(ctx, 'sess-wo2', sub.phone, ['*123#', '2', sub.number, '1', '1', '1']); // nouvelle session : langue mémorisée
    expect(pay[0].message).toContain('Seetlu sama faktiir');
    expect(pay[2].message).toContain('Xaalis bi : 12 500 FCFA');
    expect(pay[5].message).toContain('Feyu bi jàll na');
    const sms = await ctx.prisma.smsNotification.findFirstOrThrow({ where: { payment: { invoiceId: inv.id } } });
    expect(sms.language).toBe('WO');
    expect(sms.content).toContain('Salaam Awa');
    expect(sms.content).toContain('12 500 FCFA');
  });

  it('numéro d’abonné inconnu : 3 essais puis fin de session', async () => {
    const sub = await makeSubscriber(ctx);
    const s = await ussdFlow(ctx, 'sess-bad', sub.phone, ['*123#', '2', 'XYZ', 'REN99999', 'abc']);
    expect(s[2].message).toContain('introuvable');
    expect(s[3].end).toBe(false);
    expect(s[4].end).toBe(true);
    expect(s[4].message).toContain('Trop de tentatives');
  });

  it('signalement de fuite par USSD : enregistré en base, visible et modifiable au back-office', async () => {
    const sub = await makeSubscriber(ctx);
    const s = await ussdFlow(ctx, 'sess-leak', sub.phone, ['*123#', '4', sub.number, '1', 'Rue 12, Ndayane Centre', 'Grosse fuite devant la mosquée']);
    expect(s[5].end).toBe(true);
    expect(s[5].message).toMatch(/FUI-\d{4}-\d{5}/);
    const agent = await login(ctx, 'agent@ren.sn');
    const list = await http(ctx).get('/api/leak-reports?status=NEW').set(bearer(agent));
    expect(list.body.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({ type: 'CONDUITE', location: 'Rue 12, Ndayane Centre', status: 'NEW', subscriberNumber: sub.number });
    const upd = await http(ctx).put(`/api/leak-reports/${list.body.data[0].id}`).set(bearer(agent)).send({ status: 'IN_PROGRESS', comment: 'Équipe envoyée' });
    expect(upd.body).toMatchObject({ status: 'IN_PROGRESS', comment: 'Équipe envoyée', handledBy: 'agent@ren.sn' });
  });

  it('consultation de facture (fin de session) et historique des paiements', async () => {
    const sub = await makeSubscriber(ctx, { firstName: 'Moussa' });
    await makeInvoice(ctx, sub.id, { amount: 18500, status: 'OVERDUE', dueInDays: -10 });
    const c = await ussdFlow(ctx, 'sess-c', sub.phone, ['*123#', '1', sub.number]);
    expect(c[2].end).toBe(true);
    expect(c[2].message).toContain('18 500 FCFA');
    expect(c[2].message).toContain('EN RETARD');
    const none = await ussdFlow(ctx, 'sess-h', sub.phone, ['*123#', '3', sub.number]);
    expect(none[2].message).toContain('Aucun paiement');
  });

  it('chaque requête USSD répond en moins d’une seconde (hors attente du fournisseur)', async () => {
    const sub = await makeSubscriber(ctx);
    await makeInvoice(ctx, sub.id);
    const times: number[] = [];
    for (const input of ['*123#', '2', sub.number, '1', '1']) {
      const t0 = Date.now();
      await ussd(ctx, 'sess-perf', sub.phone, input);
      times.push(Date.now() - t0);
    }
    expect(Math.max(...times)).toBeLessThan(1000);
  });
});
