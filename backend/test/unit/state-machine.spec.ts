import { PaymentStatus } from '@prisma/client';
import { allowedFrom, canTransition, TRANSITIONS } from '../../src/payments/payment-state-machine';

const ALL: PaymentStatus[] = ['CREATED', 'PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'];

describe('Machine à états des paiements', () => {
  it('autorise CREATED → PENDING → SUCCESS | FAILED | EXPIRED', () => {
    expect(canTransition('CREATED', 'PENDING')).toBe(true);
    expect(canTransition('PENDING', 'SUCCESS')).toBe(true);
    expect(canTransition('PENDING', 'FAILED')).toBe(true);
    expect(canTransition('PENDING', 'EXPIRED')).toBe(true);
  });

  it('SUCCESS et FAILED sont terminaux : aucune sortie', () => {
    for (const to of ALL) {
      expect(canTransition('SUCCESS', to)).toBe(false);
      expect(canTransition('FAILED', to)).toBe(false);
    }
  });

  it('un paiement SUCCESS ne redevient jamais FAILED / PENDING / EXPIRED', () => {
    expect(TRANSITIONS.SUCCESS).toEqual([]);
    expect(allowedFrom('FAILED')).not.toContain('SUCCESS');
    expect(allowedFrom('PENDING')).toEqual(['CREATED']);
  });

  it('seule sortie d’EXPIRED : confirmation tardive vérifiée (SUCCESS)', () => {
    expect(TRANSITIONS.EXPIRED).toEqual(['SUCCESS']);
    expect(allowedFrom('SUCCESS')).toEqual(expect.arrayContaining(['PENDING', 'EXPIRED']));
  });

  it('aucun retour en arrière vers CREATED', () => {
    expect(allowedFrom('CREATED')).toEqual([]);
  });

  it('un état n’est jamais sa propre cible (les doublons sont des no-op)', () => {
    for (const s of ALL) expect(canTransition(s, s)).toBe(false);
  });
});
