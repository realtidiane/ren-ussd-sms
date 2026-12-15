export type Lang = 'FR' | 'WO';

export interface InvoiceViewParams {
  name: string;
  number: string;
  reference: string;
  amount: string; // déjà formaté "15 000"
  dueDate: string; // jj/mm/aaaa
  overdue: boolean;
  others: number; // nombre d'autres factures impayées
}

/**
 * Contrat de traduction : toute langue doit fournir TOUS ces messages.
 * Les traductions sont isolées de la logique métier (aucun texte en dur dans les services).
 */
export interface Messages {
  code: Lang;
  mainMenu: string;
  askSubscriber: string;
  invalidSubscriber: string;
  tooManyAttempts: string;
  noPayableInvoice(name: string): string;
  invoiceViewPay(p: InvoiceViewParams): string; // avec choix 1/2
  invoiceViewInfo(p: InvoiceViewParams): string; // consultation seule (fin de session)
  confirmPayment(amount: string): string;
  chooseOperator: string;
  paymentSuccess(ref: string): string;
  paymentFailed: string;
  paymentPending(ref: string): string;
  paymentInProgress(ref: string): string;
  alreadyPaid: string;
  paymentCancelled: string;
  historyEmpty: string;
  historyHeader(name: string): string;
  historyLine(date: string, amount: string, status: string): string;
  statusLabels: Record<'CREATED' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED', string>;
  leakType: string;
  leakLocation: string;
  leakDescription: string;
  leakThanks(ref: string): string;
  languageMenu: string;
  languageChanged: string;
  goodbye: string;
  invalidChoice: string;
  sessionExpired: string;
  systemError: string;
  resumePrompt: string;
  sms: {
    receipt(firstName: string, amount: string, ref: string): string;
    failure(): string;
  };
}
