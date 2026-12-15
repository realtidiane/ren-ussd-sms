/** Test 8 - Rapprochement : écarts volontairement injectés, détection exhaustive et bien catégorisée. */
import { DiscrepancyType } from '@prisma/client';
import { bearer, bootApp, Ctx, http, login, makeInvoice, makeSubscriber, resetState } from '../helpers';

let ctx: Ctx;
let supervisor: string;
let agent: string;

beforeAll(async () => {
  ctx = await bootApp();
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetState(ctx);
  supervisor = await login(ctx, 'superviseur@ren.sn');
  agent = await login(ctx, 'agent@ren.sn');
  process.env.RECONCILIATION_STALE_MS = '1000';
});
afterAll(() => {
  delete process.env.RECONCILIATION_STALE_MS;
});

async function seedPayment(opts: {
  ref: string;
  amount?: number;
  status: 'SUCCESS' | 'PENDING' | 'FAILED' | 'EXPIRED';
  providerTxId?: string;
  createdAt?: Date;
}) {
  const sub = await makeSubscriber(ctx);
  const inv = await makeInvoice(ctx, sub.id, { amount: opts.amount ?? 15000 });
  return ctx.prisma.payment.create({
    data: {
      reference: opts.ref, idempotencyKey: `K-${opts.ref}`, invoiceId: inv.id, subscriberId: sub.id, amount: opts.amount ?? 15000,
      operator: 'WAVE', phone: sub.phone, status: opts.status, providerTxId: opts.providerTxId,
      confirmedAt: opts.status === 'SUCCESS' ? new Date() : null, createdAt: opts.createdAt,
    },
  });
}
const provTx = (txId: string, merchantRef: string, amount: number, status: 'SUCCESS' | 'FAILED' | 'PENDING' = 'SUCCESS') =>
  ctx.prisma.providerTransaction.create({ data: { txId, merchantRef, operator: 'WAVE', amount, phone: '+221770000000', status, plannedOutcome: status === 'PENDING' ? 'SUCCESS' : status } });

describe('Test 8 - Rapprochement', () => {
  it('détecte 100 % des écarts injectés, sans faux positif sur les paiements sains', async () => {
    const stale = new Date(Date.now() - 5000);
    // --- 3 paiements cohérents (ne doivent produire AUCUN écart)
    for (const i of [1, 2, 3]) {
      await seedPayment({ ref: `REN-T8-OK${i}`, status: 'SUCCESS', providerTxId: `MM-OK${i}` });
      await provTx(`MM-OK${i}`, `REN-T8-OK${i}`, 15000);
    }
    await seedPayment({ ref: 'REN-T8-FAILED', status: 'FAILED', providerTxId: 'MM-FAILED' }); // échec cohérent des deux côtés
    await provTx('MM-FAILED', 'REN-T8-FAILED', 15000, 'FAILED');

    // --- 7 écarts injectés
    await seedPayment({ ref: 'REN-T8-NOPROV', status: 'SUCCESS' }); //                              1. présent chez REN, absent du fournisseur
    await provTx('MM-ORPHAN', 'REN-T8-ORPHAN', 12000); //                                           2. présent chez le fournisseur, absent chez REN
    await seedPayment({ ref: 'REN-T8-AMOUNT', amount: 10000, status: 'SUCCESS', providerTxId: 'MM-AMT' }); // 3. montants différents
    await provTx('MM-AMT', 'REN-T8-AMOUNT', 9000);
    await seedPayment({ ref: 'REN-T8-REF', status: 'SUCCESS', providerTxId: 'MM-REF' }); //          4. références différentes
    await provTx('MM-REF', 'REN-T8-REF-ALTERED', 15000);
    await seedPayment({ ref: 'REN-T8-STALE', status: 'PENDING', createdAt: stale }); //              5. en attente trop longtemps
    await seedPayment({ ref: 'REN-T8-DUP', status: 'SUCCESS', providerTxId: 'MM-DUP1' }); //         6. transaction dupliquée
    await provTx('MM-DUP1', 'REN-T8-DUP', 15000);
    await provTx('MM-DUP2', 'REN-T8-DUP', 15000);
    await seedPayment({ ref: 'REN-T8-STATUS', status: 'FAILED', providerTxId: 'MM-ST' }); //         7. échec chez REN mais succès chez le fournisseur
    await provTx('MM-ST', 'REN-T8-STATUS', 15000, 'SUCCESS');

    const res = await http(ctx).post('/api/reconciliation/run').set(bearer(supervisor)).send({});
    expect(res.status).toBe(201);
    const found: Record<string, DiscrepancyType[]> = {};
    for (const d of res.body.discrepancies) (found[d.reference] ??= []).push(d.type);

    expect(found['REN-T8-NOPROV']).toEqual(['MISSING_AT_PROVIDER']);
    expect(found['REN-T8-ORPHAN']).toEqual(['MISSING_AT_REN']);
    expect(found['REN-T8-AMOUNT']).toEqual(['AMOUNT_MISMATCH']);
    expect(found['REN-T8-REF']).toEqual(['REFERENCE_MISMATCH']);
    expect(found['REN-T8-STALE']).toEqual(['STALE_PENDING']);
    expect(found['REN-T8-DUP']).toEqual(['DUPLICATE_TRANSACTION']);
    expect(found['REN-T8-STATUS']).toEqual(['STATUS_MISMATCH']);
    // aucun faux positif
    for (const clean of ['REN-T8-OK1', 'REN-T8-OK2', 'REN-T8-OK3', 'REN-T8-FAILED']) expect(found[clean]).toBeUndefined();
    expect(res.body.anomalyCount).toBe(7);
    expect(res.body.status).toBe('COMPLETED');
    expect(res.body.comparedCount).toBeGreaterThanOrEqual(11);

    const sev = Object.fromEntries(res.body.discrepancies.map((d: any) => [d.reference, d.severity]));
    expect(sev['REN-T8-NOPROV']).toBe('CRITICAL');
    expect(sev['REN-T8-STATUS']).toBe('CRITICAL');
    const amt = res.body.discrepancies.find((d: any) => d.reference === 'REN-T8-AMOUNT');
    expect(amt).toMatchObject({ renAmount: 10000, providerAmount: 9000, status: 'OPEN' });
  });

  it('permet aux agents de consulter puis traiter un écart ; l’historique conserve les runs', async () => {
    await seedPayment({ ref: 'REN-T8-X', status: 'SUCCESS' });
    const run = await http(ctx).post('/api/reconciliation/run').set(bearer(supervisor)).send({});
    expect(run.body.anomalyCount).toBe(1);

    const list = await http(ctx).get('/api/reconciliation/discrepancies?status=OPEN').set(bearer(agent));
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    const id = list.body.data[0].id;
    const upd = await http(ctx).put(`/api/reconciliation/discrepancies/${id}`).set(bearer(agent)).send({ status: 'RESOLVED', note: 'Vérifié avec l’opérateur' });
    expect(upd.status).toBe(200);
    expect(upd.body).toMatchObject({ status: 'RESOLVED', resolutionNote: 'Vérifié avec l’opérateur', resolvedBy: 'agent@ren.sn' });
    expect(upd.body.resolvedAt).toBeTruthy();

    const runs = await http(ctx).get('/api/reconciliation').set(bearer(agent));
    expect(runs.body.total).toBe(1);
    // un agent ne peut PAS lancer un rapprochement (réservé superviseur/admin)
    expect((await http(ctx).post('/api/reconciliation/run').set(bearer(agent)).send({})).status).toBe(403);
  });

  it('un jour sans écart donne un run propre', async () => {
    await seedPayment({ ref: 'REN-T8-FINE', status: 'SUCCESS', providerTxId: 'MM-FINE' });
    await provTx('MM-FINE', 'REN-T8-FINE', 15000);
    const run = await http(ctx).post('/api/reconciliation/run').set(bearer(supervisor)).send({});
    expect(run.body.anomalyCount).toBe(0);
  });
});
