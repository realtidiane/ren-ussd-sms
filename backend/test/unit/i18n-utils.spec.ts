import { t } from '../../src/i18n';
import { fr } from '../../src/i18n/fr';
import { wo } from '../../src/i18n/wo';
import { formatFcfa, normalizePhone, hmacSha256, safeEqualHex } from '../../src/common/utils';
import { PaymentsService } from '../../src/payments/payments.service';

const params = { name: 'Tidiane Diop', number: 'REN001', reference: 'FAC-2026-12-REN001', amount: '15 000', dueDate: '30/12/2026', overdue: true, others: 2 };

describe('Traductions FR / WO', () => {
  it('les deux langues exposent exactement les mêmes clés', () => {
    expect(Object.keys(wo).sort()).toEqual(Object.keys(fr).sort());
    expect(Object.keys(wo.sms)).toEqual(Object.keys(fr.sms));
    expect(Object.keys(wo.statusLabels)).toEqual(Object.keys(fr.statusLabels));
  });

  it.each(['FR', 'WO'] as const)('%s : tous les écrans sont non vides et tiennent dans un écran USSD (≤ 182 car.)', (lang) => {
    const m = t(lang);
    const screens = [
      m.mainMenu, m.askSubscriber, m.invalidSubscriber, m.invoiceViewPay(params), m.invoiceViewInfo(params), m.confirmPayment('15 000'), m.chooseOperator,
      m.paymentSuccess('REN-2026-00001'), m.paymentFailed, m.paymentPending('REN-2026-00001'), m.paymentInProgress('REN-2026-00001'), m.alreadyPaid, m.paymentCancelled,
      m.historyEmpty, m.leakType, m.leakLocation, m.leakDescription, m.leakThanks('FUI-2026-00001'), m.languageMenu, m.languageChanged, m.goodbye,
      m.invalidChoice, m.sessionExpired, m.systemError, m.resumePrompt, m.tooManyAttempts, m.noPayableInvoice('Awa'),
    ];
    for (const s of screens) {
      expect(s.length).toBeGreaterThan(5);
      expect(s.length).toBeLessThanOrEqual(182);
    }
  });

  it('SMS de reçu conforme au modèle du cahier des charges', () => {
    expect(fr.sms.receipt('Tidiane', formatFcfa(15000), 'REN-2026-00001')).toBe(
      'REN - Régie des Eaux de Ndayane\nBonjour Tidiane,\nVotre paiement de 15 000 FCFA a été effectué avec succès.\nRéférence : REN-2026-00001.\nMerci de votre confiance.',
    );
    expect(fr.sms.failure()).toContain("Votre paiement n'a pas abouti");
    expect(wo.sms.receipt('Awa', '9 800', 'REN-2026-00002')).toContain('Salaam Awa');
  });

  it('langue inconnue : repli sur le français', () => {
    expect(t('XX').code).toBe('FR');
    expect(t(undefined).code).toBe('FR');
  });
});

describe('Utilitaires', () => {
  it('formate les montants FCFA (entiers, séparateur de milliers)', () => {
    expect(formatFcfa(15000)).toBe('15 000');
    expect(formatFcfa(999)).toBe('999');
    expect(formatFcfa(1234567)).toBe('1 234 567');
  });
  it('normalise les numéros sénégalais', () => {
    expect(normalizePhone('77 100 00 01')).toBe('+221771000001');
    expect(normalizePhone('+221 77 100 00 01')).toBe('+221771000001');
    expect(normalizePhone('00221771000001')).toBe('+221771000001');
  });
  it('génère références et clés d’idempotence au format attendu', () => {
    expect(PaymentsService.refFor(1, 2026)).toBe('REN-2026-00001');
    expect(PaymentsService.keyFor(1, 2026)).toBe('REN-PAYMENT-2026-000001');
  });
  it('HMAC : comparaison à temps constant', () => {
    const a = hmacSha256('secret', 'payload');
    expect(safeEqualHex(a, hmacSha256('secret', 'payload'))).toBe(true);
    expect(safeEqualHex(a, hmacSha256('secret', 'payload2'))).toBe(false);
    expect(safeEqualHex(a, 'abc')).toBe(false);
  });
});
