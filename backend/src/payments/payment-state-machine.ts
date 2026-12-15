import { PaymentStatus } from '@prisma/client';

/**
 * Machine à états des paiements (source unique de vérité, voir docs/payment-state-machine.md).
 *
 *   CREATED ──► PENDING ──► SUCCESS            (terminal : ne redevient JAMAIS FAILED)
 *      │           ├──────► FAILED             (terminal)
 *      │           └──────► EXPIRED ──► SUCCESS (confirmation tardive du fournisseur, vérifiée)
 *      ├──────────────────► FAILED  (jamais envoyé au fournisseur)
 *      └──────────────────► EXPIRED
 */
export const TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  CREATED: ['PENDING', 'FAILED', 'EXPIRED'],
  PENDING: ['SUCCESS', 'FAILED', 'EXPIRED'],
  SUCCESS: [],
  FAILED: [],
  EXPIRED: ['SUCCESS'],
};

export const ACTIVE_STATUSES: PaymentStatus[] = ['CREATED', 'PENDING', 'SUCCESS'];
export const FINAL_STATUSES: PaymentStatus[] = ['SUCCESS', 'FAILED', 'EXPIRED'];

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** États sources autorisés pour atteindre `to` (utilisé dans le WHERE de l'UPDATE atomique). */
export function allowedFrom(to: PaymentStatus): PaymentStatus[] {
  return (Object.keys(TRANSITIONS) as PaymentStatus[]).filter((s) => TRANSITIONS[s].includes(to));
}
