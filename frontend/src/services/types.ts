export type PaymentStatus = 'CREATED' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';
export type InvoiceStatus = 'PENDING' | 'PAID' | 'OVERDUE' | 'CANCELLED';
export type Operator = 'ORANGE_MONEY' | 'WAVE' | 'FREE_MONEY';

export interface Page<T> { data: T[]; total: number; page: number; pageSize: number }

export interface User { id: string; email: string; name: string; role: 'ADMIN' | 'SUPERVISOR' | 'AGENT'; permissions: string[] }

export interface Subscriber {
  id: string; number: string; firstName: string; lastName: string; phone: string; address: string; neighborhood: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; language: 'FR' | 'WO'; createdAt: string;
  unpaidCount?: number; unpaidAmount?: number;
}
export interface Invoice {
  id: string; reference: string; subscriberId: string; period: string; amount: number; issuedAt: string; dueDate: string;
  status: InvoiceStatus; paidAt: string | null;
  subscriber?: { id: string; number: string; firstName: string; lastName: string; phone?: string };
}
export interface Payment {
  id: string; reference: string; idempotencyKey: string; invoiceId: string; subscriberId: string; amount: number; operator: Operator;
  phone: string; status: PaymentStatus; source: 'USSD' | 'API' | 'ADMIN'; providerTxId: string | null; failureReason: string | null;
  confirmedAt: string | null; createdAt: string; updatedAt: string;
  subscriber?: { id: string; number: string; firstName: string; lastName: string };
  invoice?: { reference: string; period: string };
}
export interface PaymentEvent {
  id: string; type: string; fromStatus: PaymentStatus | null; toStatus: PaymentStatus | null; source: string; outcome: string;
  providerEventId: string | null; payload: unknown; createdAt: string;
}
export interface Sms {
  id: string; to: string; content: string; type: 'RECEIPT' | 'FAILURE' | 'INFO'; status: 'QUEUED' | 'SENT' | 'FAILED'; language: string;
  sentAt: string | null; createdAt: string; paymentId: string | null; payment?: { id: string; reference: string; amount: number } | null;
}
export interface Run {
  id: string; date: string; status: string; trigger: string; triggeredBy: string | null; renCount: number; providerCount: number;
  comparedCount: number; anomalyCount: number; startedAt: string; finishedAt: string | null;
}
export interface Discrepancy {
  id: string; runId: string; reference: string; type: string; renAmount: number | null; providerAmount: number | null; date: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; status: 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'IGNORED'; note: string | null;
  resolutionNote: string | null; resolvedBy: string | null; resolvedAt: string | null; paymentId: string | null; providerTxId: string | null;
}
export interface Leak {
  id: string; reference: string; subscriberNumber: string; phone: string | null; type: string; location: string; description: string;
  status: 'NEW' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED'; comment: string | null; handledBy: string | null; createdAt: string; updatedAt: string;
  subscriber?: { firstName: string; lastName: string; neighborhood: string } | null;
}
export interface AuditLog {
  id: string; userEmail: string | null; action: string; entity: string | null; entityId: string | null; result: string; ip: string | null; createdAt: string; details: unknown;
}
export interface SimConfig {
  outcome: 'SUCCESS' | 'FAILURE'; api: 'NORMAL' | 'TIMEOUT' | 'UNAVAILABLE' | 'SLOW';
  webhook: 'NORMAL' | 'DELAYED' | 'DUPLICATE' | 'BEFORE_RESPONSE' | 'NONE'; apiDelayMs: number; webhookDelayMs: number; settleDelayMs: number | null;
}
export interface ProviderTx {
  txId: string; merchantRef: string; operator: Operator; amount: number; status: 'PENDING' | 'SUCCESS' | 'FAILED'; createdAt: string; settledAt: string | null; webhookCount: number;
}
export interface Overview {
  subscribers: number; invoicesIssued: number; unpaidInvoices: number; unpaidAmount: number; paymentsToday: number; successfulPayments: number;
  collectedTotal: number; collectedToday: number; successToday: number; pendingPayments: number; failedPayments: number; leakReports: number;
  leakReportsNew: number; openDiscrepancies: number; smsSent: number;
}
export interface UssdResponse { sessionId: string; type: 'CON' | 'END'; end: boolean; message: string; state: string; language: 'FR' | 'WO'; paymentScreen: number }
