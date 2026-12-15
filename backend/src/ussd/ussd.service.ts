import { HttpException, Injectable, Logger } from '@nestjs/common';
import { Operator, Subscriber } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { PaymentsService } from '../payments/payments.service';
import { LeakReportsService } from '../leak-reports/leak-reports.service';
import { UssdSessionStore } from './ussd-session.store';
import { ResumeSnapshot, UssdRequest, UssdResponse, UssdSessionData, UssdState } from './ussd.types';
import { cfg } from '../common/config';
import { formatFcfa, normalizePhone, pad, sleep } from '../common/utils';
import { Lang, Messages, t } from '../i18n';

const OPERATORS: Record<string, Operator> = { '1': 'ORANGE_MONEY', '2': 'WAVE', '3': 'FREE_MONEY' };
const LEAK_TYPES: Record<string, string> = { '1': 'CONDUITE', '2': 'COMPTEUR', '3': 'BORNE', '4': 'AUTRE' };
const PAYMENT_SCREEN: Partial<Record<UssdState, number>> = { ASK_SUBSCRIBER: 1, INVOICE: 2, CONFIRM: 3, OPERATOR: 4 };

const fmtDate = (d: Date) => `${pad(d.getUTCDate(), 2)}/${pad(d.getUTCMonth() + 1, 2)}/${d.getUTCFullYear()}`;
const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

interface Reply {
  message: string;
  end?: boolean;
  paymentScreen?: number;
}

@Injectable()
export class UssdService {
  private readonly logger = new Logger(UssdService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly store: UssdSessionStore,
    private readonly payments: PaymentsService,
    private readonly leaks: LeakReportsService,
  ) {}

  /** Point d'entrée unique d'une requête USSD (une requête = un écran). */
  async handle(req: UssdRequest): Promise<UssdResponse> {
    const t0 = Date.now();
    const phone = normalizePhone(req.phoneNumber);
    const input = (req.input ?? '').toString().trim();

    // Une seule requête à la fois par session : aucune course sur l'état de navigation.
    let token: string | null = null;
    for (let i = 0; i < 40 && !token; i++) {
      token = await this.redis.lock(`ussd:${req.sessionId}`, 20_000);
      if (!token) await sleep(75);
    }
    let res: UssdResponse;
    try {
      res = await this.process(req.sessionId, phone, input);
    } catch (e) {
      this.logger.error(`USSD ${req.sessionId}: ${(e as Error).stack ?? e}`);
      const m = t((await this.store.getLang(phone)) ?? 'FR');
      res = { sessionId: req.sessionId, type: 'END', end: true, message: m.systemError, state: 'END', language: m.code, paymentScreen: 0 };
    } finally {
      if (token) await this.redis.unlock(`ussd:${req.sessionId}`, token).catch(() => undefined);
    }
    void this.store.log({ sessionId: req.sessionId, phone, input: input.slice(0, 200), response: res.message.slice(0, 1000), state: res.state, latencyMs: Date.now() - t0 });
    return res;
  }

  private async process(sessionId: string, phone: string, input: string): Promise<UssdResponse> {
    let s = await this.store.get(sessionId);
    const isDial = input === '' || /^\*[\d*]*#$/.test(input);

    if (!s) {
      if (!isDial) {
        // Session expirée (TTL Redis) : on n'exécute RIEN ; le paiement éventuel suit son cours côté serveur.
        const lang = (await this.store.getLang(phone)) ?? 'FR';
        return { sessionId, type: 'END', end: true, message: t(lang).sessionExpired, state: 'END', language: lang, paymentScreen: 0 };
      }
      s = await this.newSession(sessionId, phone);
      const reply = await this.entryScreen(s);
      return this.finish(s, reply);
    }

    if (s.ended) {
      // Rejeu d'une requête après la fin de session : même réponse, aucune nouvelle action.
      return { sessionId, type: 'END', end: true, message: s.lastResponse ?? t(s.lang).goodbye, state: 'END', language: s.lang, paymentScreen: 0 };
    }

    s.steps += 1;
    let reply: Reply;
    if (input !== '' && isDial) {
      reply = await this.entryScreen(s, true); // recomposition du code en cours de session
    } else if (input === '') {
      reply = await this.render(s); // réaffiche l'écran courant (reprise après coupure réseau)
    } else {
      reply = await this.step(s, input);
    }
    return this.finish(s, reply);
  }

  private async newSession(sessionId: string, phone: string): Promise<UssdSessionData> {
    let lang = await this.store.getLang(phone);
    if (!lang) {
      const sub = await this.prisma.subscriber.findFirst({ where: { phone }, select: { language: true } });
      lang = (sub?.language as Lang) ?? 'FR';
    }
    return { sessionId, phone, lang, state: 'MAIN', attempts: 0, steps: 1, startedAt: Date.now() };
  }

  /** Premier écran : reprise proposée si une opération de paiement a été interrompue. */
  private async entryScreen(s: UssdSessionData, restart = false): Promise<Reply> {
    if (restart) {
      s.flow = undefined; s.attempts = 0; s.subscriberNumber = undefined; s.invoiceId = undefined; s.idemKey = undefined;
    }
    const snap = await this.store.getResume(s.phone);
    if (snap && (await this.resumable(snap))) {
      s.state = 'RESUME';
      return { message: t(s.lang).resumePrompt };
    }
    if (snap) await this.store.clearResume(s.phone);
    s.state = 'MAIN';
    return { message: t(s.lang).mainMenu };
  }

  private async resumable(snap: ResumeSnapshot): Promise<boolean> {
    const inv = await this.prisma.invoice.findUnique({ where: { id: snap.invoiceId } });
    if (!inv || !['PENDING', 'OVERDUE'].includes(inv.status)) return false;
    return !(await this.payments.activeForInvoice(inv.id));
  }

  private finish(s: UssdSessionData, reply: Reply): Promise<UssdResponse> | UssdResponse {
    const end = !!reply.end;
    if (end) {
      s.ended = true;
      s.state = 'END';
      s.lastResponse = reply.message;
    }
    const res: UssdResponse = {
      sessionId: s.sessionId,
      type: end ? 'END' : 'CON',
      end,
      message: reply.message,
      state: s.state,
      language: s.lang,
      paymentScreen: reply.paymentScreen ?? (end && s.flow === 'PAY' && s.state === 'END' ? 5 : (PAYMENT_SCREEN[s.state] ?? 0)),
    };
    return this.store.save(s).then(() => res);
  }

  /** Affiche l'écran correspondant à l'état courant (sans consommer de saisie). */
  private async render(s: UssdSessionData): Promise<Reply> {
    const m = t(s.lang);
    switch (s.state) {
      case 'RESUME': return { message: m.resumePrompt };
      case 'MAIN': return { message: m.mainMenu };
      case 'ASK_SUBSCRIBER': return { message: m.askSubscriber, paymentScreen: 1 };
      case 'INVOICE': return this.invoiceScreen(s, m);
      case 'CONFIRM': return { message: m.confirmPayment(formatFcfa(s.amount ?? 0)), paymentScreen: 3 };
      case 'OPERATOR': return { message: m.chooseOperator, paymentScreen: 4 };
      case 'LANG': return { message: m.languageMenu };
      case 'LEAK_TYPE': return { message: m.leakType };
      case 'LEAK_LOCATION': return { message: m.leakLocation };
      case 'LEAK_DESC': return { message: m.leakDescription };
      default: return { message: m.mainMenu };
    }
  }

  private bad(s: UssdSessionData, m: Messages, screen: Reply): Reply {
    return { ...screen, message: `${m.invalidChoice}\n${screen.message}` };
  }

  // ------------------------------------------------------------------ machine de navigation
  private async step(s: UssdSessionData, input: string): Promise<Reply> {
    const m = t(s.lang);
    switch (s.state) {
      case 'RESUME': {
        const snap = await this.store.getResume(s.phone);
        if (input === '1' && snap && (await this.resumable(snap))) {
          s.flow = 'PAY'; s.subscriberNumber = snap.subscriberNumber; s.subscriberId = snap.subscriberId; s.invoiceId = snap.invoiceId;
          s.idemKey = snap.idemKey;
          const inv = await this.prisma.invoice.findUniqueOrThrow({ where: { id: snap.invoiceId } });
          s.amount = inv.amount; s.invoiceRef = inv.reference;
          s.state = snap.state;
          return this.render(s);
        }
        if (input === '1' || input === '2') {
          await this.store.clearResume(s.phone);
          s.state = 'MAIN';
          return { message: m.mainMenu };
        }
        return this.bad(s, m, { message: m.resumePrompt });
      }

      case 'MAIN':
        switch (input) {
          case '1': s.flow = 'CONSULT'; s.state = 'ASK_SUBSCRIBER'; s.attempts = 0; return { message: m.askSubscriber };
          case '2': s.flow = 'PAY'; s.state = 'ASK_SUBSCRIBER'; s.attempts = 0; return { message: m.askSubscriber, paymentScreen: 1 };
          case '3': s.flow = 'HISTORY'; s.state = 'ASK_SUBSCRIBER'; s.attempts = 0; return { message: m.askSubscriber };
          case '4': s.flow = 'LEAK'; s.state = 'ASK_SUBSCRIBER'; s.attempts = 0; return { message: m.askSubscriber };
          case '5': s.state = 'LANG'; return { message: m.languageMenu };
          case '6': return { message: m.goodbye, end: true };
          default: return this.bad(s, m, { message: m.mainMenu });
        }

      case 'ASK_SUBSCRIBER': return this.onSubscriber(s, m, input);

      case 'INVOICE':
        if (input === '1') {
          s.idemKey = s.idemKey ?? (await this.payments.generateIdempotencyKey()); // figée : un rejeu ne peut pas créer un 2e paiement
          s.state = 'CONFIRM';
          await this.saveSnapshot(s, 'CONFIRM');
          return { message: m.confirmPayment(formatFcfa(s.amount ?? 0)), paymentScreen: 3 };
        }
        if (input === '2') { s.state = 'MAIN'; s.flow = undefined; await this.store.clearResume(s.phone); return { message: m.mainMenu }; }
        return this.bad(s, m, await this.invoiceScreen(s, m));

      case 'CONFIRM':
        if (input === '1') { s.state = 'OPERATOR'; await this.saveSnapshot(s, 'OPERATOR'); return { message: m.chooseOperator, paymentScreen: 4 }; }
        if (input === '2') { await this.store.clearResume(s.phone); return { message: m.paymentCancelled, end: true, paymentScreen: 5 }; }
        return this.bad(s, m, { message: m.confirmPayment(formatFcfa(s.amount ?? 0)), paymentScreen: 3 });

      case 'OPERATOR': {
        const operator = OPERATORS[input];
        if (!operator) return this.bad(s, m, { message: m.chooseOperator, paymentScreen: 4 });
        return this.pay(s, m, operator);
      }

      case 'LANG': {
        const lang: Lang | null = input === '1' ? 'FR' : input === '2' ? 'WO' : null;
        if (!lang) return this.bad(s, m, { message: m.languageMenu });
        s.lang = lang;
        await this.store.setLang(s.phone, lang);
        await this.prisma.subscriber.updateMany({ where: { phone: s.phone }, data: { language: lang } });
        s.state = 'MAIN';
        return { message: `${t(lang).languageChanged}\n\n${t(lang).mainMenu}` };
      }

      case 'LEAK_TYPE': {
        const type = LEAK_TYPES[input];
        if (!type) return this.bad(s, m, { message: m.leakType });
        s.leakType = type; s.state = 'LEAK_LOCATION';
        return { message: m.leakLocation };
      }
      case 'LEAK_LOCATION': {
        const v = clean(input, 200);
        if (v.length < 3) return this.bad(s, m, { message: m.leakLocation });
        s.leakLocation = v; s.state = 'LEAK_DESC';
        return { message: m.leakDescription };
      }
      case 'LEAK_DESC': {
        const v = clean(input, 500);
        if (v.length < 3) return this.bad(s, m, { message: m.leakDescription });
        const report = await this.leaks.create({ subscriberNumber: s.subscriberNumber!, type: s.leakType!, location: s.leakLocation!, description: v, phone: s.phone });
        return { message: m.leakThanks(report.reference), end: true };
      }
      default:
        return { message: m.mainMenu };
    }
  }

  private async onSubscriber(s: UssdSessionData, m: Messages, raw: string): Promise<Reply> {
    let number = raw.toUpperCase().replace(/\s+/g, '');
    if (/^\d{1,6}$/.test(number)) number = `REN${pad(Number(number), 3)}`; // raccourci : "1" -> REN001
    const sub = /^REN\d{3,6}$/.test(number) ? await this.prisma.subscriber.findUnique({ where: { number } }) : null;
    if (!sub || sub.status === 'CLOSED') {
      s.attempts += 1;
      if (s.attempts >= 3) return { message: m.tooManyAttempts, end: true };
      return { message: m.invalidSubscriber, paymentScreen: s.flow === 'PAY' ? 1 : 0 };
    }
    s.subscriberNumber = sub.number;
    s.subscriberId = sub.id;
    const name = `${sub.firstName} ${sub.lastName}`;

    switch (s.flow) {
      case 'LEAK':
        s.state = 'LEAK_TYPE';
        return { message: m.leakType };

      case 'HISTORY': {
        const rows = await this.prisma.payment.findMany({ where: { subscriberId: sub.id }, orderBy: { createdAt: 'desc' }, take: 4 });
        if (!rows.length) return { message: m.historyEmpty, end: true };
        // Les paiements en attente sont revérifiés : l'abonné peut contrôler le statut après une coupure.
        const fresh = await Promise.all(rows.map((p) => (p.status === 'PENDING' ? this.payments.verifyAndApply(p.id, 'USSD_HISTORY').catch(() => p) : p)));
        const lines = fresh.map((p) => m.historyLine(`${pad(p.createdAt.getUTCDate(), 2)}/${pad(p.createdAt.getUTCMonth() + 1, 2)}`, formatFcfa(p.amount), m.statusLabels[p.status]));
        return { message: `${m.historyHeader(sub.firstName)}\n${lines.join('\n')}`, end: true };
      }

      case 'CONSULT':
      case 'PAY': {
        const payable = await this.prisma.invoice.findMany({ where: { subscriberId: sub.id, status: { in: ['PENDING', 'OVERDUE'] } }, orderBy: [{ dueDate: 'asc' }, { period: 'asc' }] });
        if (!payable.length) return { message: m.noPayableInvoice(sub.firstName), end: true };
        const inv = payable[0];
        s.invoiceId = inv.id; s.invoiceRef = inv.reference; s.amount = inv.amount;
        s.attempts = 0;
        if (s.flow === 'CONSULT') return { message: m.invoiceViewInfo(this.viewParams(sub, name, inv, payable.length - 1)), end: true };

        const active = await this.payments.activeForInvoice(inv.id);
        if (active) {
          const p = active.status === 'PENDING' ? await this.payments.verifyAndApply(active.id, 'USSD_REDIAL').catch(() => active) : active;
          if (p.status === 'SUCCESS') return { message: m.alreadyPaid, end: true, paymentScreen: 5 };
          return { message: m.paymentInProgress(p.reference), end: true, paymentScreen: 5 };
        }
        s.state = 'INVOICE';
        await this.saveSnapshot(s, 'INVOICE');
        return this.invoiceScreen(s, m, sub, payable.length - 1);
      }
      default:
        s.state = 'MAIN';
        return { message: m.mainMenu };
    }
  }

  private viewParams(sub: Subscriber, name: string, inv: { reference: string; amount: number; dueDate: Date }, others: number) {
    return { name, number: sub.number, reference: inv.reference, amount: formatFcfa(inv.amount), dueDate: fmtDate(inv.dueDate), overdue: inv.dueDate.getTime() < Date.now(), others };
  }

  private async invoiceScreen(s: UssdSessionData, m: Messages, subIn?: Subscriber, othersIn?: number): Promise<Reply> {
    const sub = subIn ?? (await this.prisma.subscriber.findUniqueOrThrow({ where: { id: s.subscriberId! } }));
    const inv = await this.prisma.invoice.findUniqueOrThrow({ where: { id: s.invoiceId! } });
    const others = othersIn ?? Math.max(0, (await this.prisma.invoice.count({ where: { subscriberId: sub.id, status: { in: ['PENDING', 'OVERDUE'] } } })) - 1);
    return { message: m.invoiceViewPay(this.viewParams(sub, `${sub.firstName} ${sub.lastName}`, inv, others)), paymentScreen: 2 };
  }

  private saveSnapshot(s: UssdSessionData, state: ResumeSnapshot['state']) {
    return this.store.saveResume(s.phone, {
      flow: 'PAY', state, subscriberNumber: s.subscriberNumber!, subscriberId: s.subscriberId!, invoiceId: s.invoiceId!, idemKey: s.idemKey, savedAt: Date.now(),
    });
  }

  // ------------------------------------------------------------------ écran 5 : paiement
  private async pay(s: UssdSessionData, m: Messages, operator: Operator, retried = false): Promise<Reply> {
    try {
      const { payment } = await this.payments.initiate({
        invoiceId: s.invoiceId!,
        operator,
        phone: s.phone,
        idempotencyKey: s.idemKey,
        source: 'USSD',
      });
      const final = await this.payments.waitForFinal(payment.id, cfg.ussdPaymentWaitMs);
      await this.store.clearResume(s.phone);
      switch (final.status) {
        case 'SUCCESS': return { message: m.paymentSuccess(final.reference), end: true, paymentScreen: 5 };
        case 'FAILED':
        case 'EXPIRED': return { message: m.paymentFailed, end: true, paymentScreen: 5 };
        default: return { message: m.paymentPending(final.reference), end: true, paymentScreen: 5 };
      }
    } catch (e) {
      await this.store.clearResume(s.phone);
      if (e instanceof HttpException) {
        const body = e.getResponse() as { code?: string; reference?: string };
        // Clé reprise d'une session interrompue mais opérateur différent cette fois : nouvelle clé, une seule relance.
        // Aucun risque de double paiement : l'index unique partiel (1 paiement actif/facture) reste le garde-fou.
        if (body.code === 'IDEMPOTENCY_KEY_REUSED' && !retried) {
          return this.pay({ ...s, idemKey: await this.payments.generateIdempotencyKey() }, m, operator, true);
        }
        if (body.code === 'INVOICE_ALREADY_PAID') return { message: m.alreadyPaid, end: true, paymentScreen: 5 };
        if (body.code === 'PAYMENT_ALREADY_IN_PROGRESS' && body.reference) return { message: m.paymentInProgress(body.reference), end: true, paymentScreen: 5 };
        if (body.code === 'IDEMPOTENCY_IN_PROGRESS') return { message: m.paymentInProgress(s.invoiceRef ?? ''), end: true, paymentScreen: 5 };
      }
      this.logger.error(`Paiement USSD: ${(e as Error).message}`);
      return { message: m.paymentFailed, end: true, paymentScreen: 5 };
    }
  }
}
