import { Operator, PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { ROLE_DEFINITIONS } from '../auth/permissions';
import { formatFcfa, pad } from '../common/utils';
import { t } from '../i18n';

const DEFAULT_DEMO_PASSWORD = 'Ren@2026-demo'; // démonstration uniquement ; surchargeable via SEED_DEMO_PASSWORD

const FIRST = ['Tidiane', 'Awa', 'Moussa', 'Fatou', 'Cheikh', 'Aminata', 'Ibrahima', 'Mariama', 'Ousmane', 'Khady', 'Mamadou', 'Seynabou', 'Abdoulaye', 'Rokhaya', 'Pape Samba', 'Coumba', 'Serigne', 'Dieynaba', 'Babacar', 'Adama'];
const LAST = ['Diop', 'Ndiaye', 'Fall', 'Sow', 'Ba', 'Sarr', 'Gueye', 'Faye', 'Diallo', 'Mbaye', 'Sy', 'Thiam', 'Ndoye', 'Cissé', 'Diouf', 'Seck', 'Mbacké', 'Kane', 'Lô', 'Sène'];
const HOODS = ['Ndayane Centre', 'Sindia Nord', 'Popenguine Plage', 'Bargny Gare', 'Sangalkam', 'Keur Mbaye Fall', 'Diamniadio', 'Yène Tode'];
const STREETS = ['Rue 12', 'Avenue Cheikh Anta Diop', 'Rue des Pêcheurs', 'Cité Fadia', 'Route de la Corniche', 'Rue 7 Sicap', 'Allée des Baobabs', 'Cité Keur Gorgui'];
const WOLOF = new Set([3, 7, 12, 16]);
const OPS: Operator[] = ['ORANGE_MONEY', 'WAVE', 'FREE_MONEY'];

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const day = (offset: number, base = new Date()) => {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  return new Date(d.getTime() + offset * 86_400_000);
};

export async function resetDatabase(prisma: PrismaClient) {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE "audit_logs","reconciliation_discrepancies","reconciliation_runs","leak_reports","ussd_logs","ussd_sessions","sms_notifications","provider_transactions","idempotency_keys","payment_events","payments","invoices","subscribers","users","roles" RESTART IDENTITY CASCADE`,
  );
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "payment_ref_seq" RESTART WITH 1`);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "leak_ref_seq" RESTART WITH 1`);
}

/** Rôles + comptes agents (idempotent). */
export async function seedAccounts(prisma: PrismaClient) {
  const password = process.env.SEED_DEMO_PASSWORD || DEFAULT_DEMO_PASSWORD;
  const hash = await bcrypt.hash(password, 10);
  const roles: Record<string, string> = {};
  for (const r of ROLE_DEFINITIONS) {
    const row = await prisma.role.upsert({ where: { name: r.name }, update: { permissions: r.permissions, label: r.label }, create: r });
    roles[r.name] = row.id;
  }
  const users = [
    { email: 'admin@ren.sn', name: 'Aïssatou Diagne (Administratrice)', role: 'ADMIN' },
    { email: 'superviseur@ren.sn', name: 'Malick Gaye (Superviseur)', role: 'SUPERVISOR' },
    { email: 'agent@ren.sn', name: 'Ndèye Sarr (Agent)', role: 'AGENT' },
  ];
  for (const u of users) {
    await prisma.user.upsert({ where: { email: u.email }, update: {}, create: { email: u.email, name: u.name, passwordHash: hash, roleId: roles[u.role] } });
  }
}

/** Données fictives réalistes (contexte sénégalais). Montants en FCFA entiers. */
export async function seedDemoData(prisma: PrismaClient) {
  const rand = rng(2026);
  const now = new Date();
  const periods = ['2026-10', '2026-11', '2026-12'];
  const dueOf: Record<string, Date> = { '2026-10': day(-30), '2026-11': day(-5), '2026-12': day(14) };
  const issuedOf: Record<string, Date> = { '2026-10': day(-60), '2026-11': day(-35), '2026-12': day(-2) };

  type Plan = { n: number; invoices: Record<string, { amount: number; state: 'PAID' | 'PENDING' | 'OVERDUE' | 'FAILED_THEN_PENDING'; paidDaysAgo?: number }> };
  const amountFor = (i: number, p: string) => Math.round((8000 + ((i * 3731 + p.charCodeAt(6) * 977) % 18000)) / 100) * 100;

  const plans: Plan[] = [];
  for (let i = 1; i <= 20; i++) {
    const inv: Plan['invoices'] = {};
    if (i === 1) { // impayée récente
      inv['2026-10'] = { amount: 14200, state: 'PAID', paidDaysAgo: 28 }; inv['2026-11'] = { amount: 13800, state: 'PAID', paidDaysAgo: 4 }; inv['2026-12'] = { amount: 15000, state: 'PENDING' };
    } else if (i === 2) { // a tout payé
      inv['2026-10'] = { amount: 9900, state: 'PAID', paidDaysAgo: 25 }; inv['2026-11'] = { amount: 10400, state: 'PAID', paidDaysAgo: 9 }; inv['2026-12'] = { amount: 10100, state: 'PAID', paidDaysAgo: 1 };
    } else if (i === 3) { // plusieurs factures, dont en retard
      inv['2026-10'] = { amount: 18500, state: 'OVERDUE' }; inv['2026-11'] = { amount: 17200, state: 'OVERDUE' }; inv['2026-12'] = { amount: 16800, state: 'PENDING' };
    } else if (i === 4) { // en retard
      inv['2026-10'] = { amount: 21000, state: 'PAID', paidDaysAgo: 20 }; inv['2026-11'] = { amount: 22500, state: 'OVERDUE' };
    } else if (i === 5) {
      inv['2026-11'] = { amount: 9500, state: 'PAID', paidDaysAgo: 7 }; inv['2026-12'] = { amount: 9800, state: 'PENDING' };
    } else {
      for (const p of periods) {
        const r = rand();
        const amount = amountFor(i, p);
        if (p === '2026-12') inv[p] = r < 0.5 ? { amount, state: 'PENDING' } : { amount, state: 'PAID', paidDaysAgo: Math.floor(rand() * 6) };
        else if (p === '2026-11') inv[p] = r < 0.25 ? { amount, state: 'OVERDUE' } : { amount, state: 'PAID', paidDaysAgo: 1 + Math.floor(rand() * 12) };
        else inv[p] = r < 0.1 ? { amount, state: 'OVERDUE' } : { amount, state: 'PAID', paidDaysAgo: 14 + Math.floor(rand() * 14) };
      }
    }
    plans.push({ n: i, invoices: inv });
  }

  const nextSeq = async () => Number((await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('payment_ref_seq') AS n`)[0].n);
  const year = now.getUTCFullYear();

  for (const plan of plans) {
    const i = plan.n;
    const number = `REN${pad(i, 3)}`;
    const lang = WOLOF.has(i) ? 'WO' : 'FR';
    const sub = await prisma.subscriber.upsert({
      where: { number },
      update: {},
      create: {
        number,
        firstName: FIRST[i - 1],
        lastName: LAST[i - 1],
        phone: `+22177${pad(1000000 + i, 7)}`,
        address: `${(i * 7) % 60 + 1} ${STREETS[i % STREETS.length]}`,
        neighborhood: HOODS[i % HOODS.length],
        language: lang,
        status: i === 18 ? 'SUSPENDED' : 'ACTIVE',
        createdAt: day(-400 + i * 9),
      },
    });

    for (const [period, spec] of Object.entries(plan.invoices)) {
      const paidAt = spec.state === 'PAID' ? new Date(now.getTime() - (spec.paidDaysAgo ?? 1) * 86_400_000 - Math.floor(rand() * 6) * 3_600_000) : null;
      const invoice = await prisma.invoice.create({
        data: {
          reference: `FAC-${period}-${number}`,
          subscriberId: sub.id,
          period,
          amount: spec.amount,
          issuedAt: issuedOf[period],
          dueDate: dueOf[period],
          status: spec.state === 'PAID' ? 'PAID' : spec.state === 'OVERDUE' ? 'OVERDUE' : 'PENDING',
          paidAt,
        },
      });
      if (spec.state !== 'PAID' || !paidAt) continue;

      const seq = await nextSeq();
      const reference = `REN-${year}-${pad(seq, 5)}`;
      const operator = OPS[Math.floor(rand() * 3)];
      const txId = `MM-${(0xa00000 + seq * 7919).toString(16).toUpperCase()}${pad(seq, 4)}`;
      const payment = await prisma.payment.create({
        data: {
          reference, idempotencyKey: `REN-PAYMENT-${year}-${pad(seq, 6)}`, invoiceId: invoice.id, subscriberId: sub.id, amount: spec.amount,
          operator, phone: sub.phone, status: 'SUCCESS', source: rand() < 0.8 ? 'USSD' : 'API', providerTxId: txId, confirmedAt: paidAt,
          createdAt: new Date(paidAt.getTime() - 4000), updatedAt: paidAt,
        },
      });
      await prisma.providerTransaction.create({
        data: { txId, merchantRef: reference, operator, amount: spec.amount, phone: sub.phone, status: 'SUCCESS', plannedOutcome: 'SUCCESS', webhookCount: 1, createdAt: new Date(paidAt.getTime() - 3500), settledAt: paidAt },
      });
      await prisma.paymentEvent.createMany({
        data: [
          { paymentId: payment.id, type: 'CREATED', toStatus: 'CREATED', source: payment.source, createdAt: payment.createdAt },
          { paymentId: payment.id, type: 'TRANSITION', fromStatus: 'CREATED', toStatus: 'PENDING', source: 'INITIATE', createdAt: payment.createdAt },
          { paymentId: payment.id, providerEventId: `evt_${txId}`, type: 'WEBHOOK', fromStatus: 'PENDING', toStatus: 'SUCCESS', source: 'WEBHOOK', createdAt: paidAt },
        ],
      });
      await prisma.smsNotification.create({
        data: {
          dedupKey: `RECEIPT:${payment.id}`, to: sub.phone, type: 'RECEIPT', language: sub.language, status: 'SENT', attempts: 1, paymentId: payment.id,
          content: t(sub.language).sms.receipt(sub.firstName, formatFcfa(spec.amount), reference), sentAt: paidAt, createdAt: paidAt,
        },
      });
    }

    // Quelques paiements échoués historiques (sans effet sur les factures)
    if ([6, 9, 11, 15].includes(i)) {
      const pending = await prisma.invoice.findFirst({ where: { subscriberId: sub.id, status: { in: ['PENDING', 'OVERDUE'] } } });
      if (pending) {
        const seq = await nextSeq();
        const reference = `REN-${year}-${pad(seq, 5)}`;
        const at = new Date(now.getTime() - (2 + i % 5) * 86_400_000);
        const txId = `MM-F${pad(seq, 6)}`;
        const operator = OPS[i % 3];
        const payment = await prisma.payment.create({
          data: { reference, idempotencyKey: `REN-PAYMENT-${year}-${pad(seq, 6)}`, invoiceId: pending.id, subscriberId: sub.id, amount: pending.amount, operator, phone: sub.phone, status: 'FAILED', source: 'USSD', providerTxId: txId, failureReason: 'PROVIDER_FAILED', createdAt: at, updatedAt: at },
        });
        await prisma.providerTransaction.create({ data: { txId, merchantRef: reference, operator, amount: pending.amount, phone: sub.phone, status: 'FAILED', plannedOutcome: 'FAILED', webhookCount: 1, createdAt: at, settledAt: at } });
        await prisma.smsNotification.create({
          data: { dedupKey: `FAILURE:${payment.id}`, to: sub.phone, type: 'FAILURE', language: sub.language, status: 'SENT', attempts: 1, paymentId: payment.id, content: t(sub.language).sms.failure(), sentAt: at, createdAt: at },
        });
      }
    }
  }

  // Signalements de fuite d'exemple
  const samples = [
    { n: 'REN006', type: 'CONDUITE', location: 'Rue 12, Sindia Nord', description: 'Fuite importante sur la conduite principale devant la boutique.', status: 'NEW' as const },
    { n: 'REN009', type: 'COMPTEUR', location: 'Cité Fadia, Bargny Gare', description: 'Le compteur tourne sans consommation.', status: 'IN_PROGRESS' as const },
    { n: 'REN014', type: 'BORNE', location: 'Borne-fontaine du marché, Diamniadio', description: 'Robinet cassé, eau qui coule en continu.', status: 'RESOLVED' as const },
  ];
  for (const s of samples) {
    const sub = await prisma.subscriber.findUnique({ where: { number: s.n } });
    if (!sub) continue;
    const seq = Number((await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('leak_ref_seq') AS n`)[0].n);
    await prisma.leakReport.create({
      data: { reference: `FUI-${year}-${pad(seq, 5)}`, subscriberId: sub.id, subscriberNumber: sub.number, phone: sub.phone, type: s.type, location: s.location, description: s.description, status: s.status, comment: s.status === 'NEW' ? null : 'Équipe technique informée.', createdAt: day(-3 - seq) },
    });
  }
}

/** Insère les données de démo si la base est vide ; `force` réinitialise tout. */
export async function seedIfEmpty(prisma: PrismaClient, force = false) {
  if (force) await resetDatabase(prisma);
  await seedAccounts(prisma);
  if ((await prisma.subscriber.count()) === 0) await seedDemoData(prisma);
}
