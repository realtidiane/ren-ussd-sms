import { Lang } from '../i18n';

export type UssdState =
  | 'RESUME'
  | 'MAIN'
  | 'ASK_SUBSCRIBER'
  | 'INVOICE'
  | 'CONFIRM'
  | 'OPERATOR'
  | 'LANG'
  | 'LEAK_TYPE'
  | 'LEAK_LOCATION'
  | 'LEAK_DESC'
  | 'END';

export type UssdFlow = 'CONSULT' | 'PAY' | 'HISTORY' | 'LEAK';

export interface UssdSessionData {
  sessionId: string;
  phone: string;
  lang: Lang;
  state: UssdState;
  flow?: UssdFlow;
  attempts: number;
  subscriberNumber?: string;
  subscriberId?: string;
  invoiceId?: string;
  invoiceRef?: string;
  amount?: number;
  idemKey?: string; // clé d'idempotence figée dès l'écran de confirmation
  leakType?: string;
  leakLocation?: string;
  steps: number;
  startedAt: number;
  ended?: boolean;
  lastResponse?: string;
}

export interface ResumeSnapshot {
  flow: 'PAY';
  state: 'INVOICE' | 'CONFIRM' | 'OPERATOR';
  subscriberNumber: string;
  subscriberId: string;
  invoiceId: string;
  idemKey?: string;
  savedAt: number;
}

export interface UssdRequest {
  sessionId: string;
  phoneNumber: string;
  input?: string;
}

export interface UssdResponse {
  sessionId: string;
  type: 'CON' | 'END';
  end: boolean;
  message: string;
  state: UssdState;
  language: Lang;
  /** Numéro d'écran dans le parcours de paiement (1..5), 0 sinon. */
  paymentScreen: number;
}
