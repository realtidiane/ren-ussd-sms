-- CreateEnum
CREATE TYPE "SubscriberStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('FR', 'WO');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('PENDING', 'PAID', 'OVERDUE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCESS', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "Operator" AS ENUM ('ORANGE_MONEY', 'WAVE', 'FREE_MONEY');

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('USSD', 'API', 'ADMIN');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "SmsType" AS ENUM ('RECEIPT', 'FAILURE', 'INFO');

-- CreateEnum
CREATE TYPE "ProviderTxStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "UssdSessionStatus" AS ENUM ('ACTIVE', 'ENDED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "DiscrepancyType" AS ENUM ('MISSING_AT_PROVIDER', 'MISSING_AT_REN', 'AMOUNT_MISMATCH', 'REFERENCE_MISMATCH', 'STATUS_MISMATCH', 'STALE_PENDING', 'DUPLICATE_TRANSACTION');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ResolutionStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED', 'IGNORED');

-- CreateEnum
CREATE TYPE "LeakStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'RESOLVED', 'REJECTED');

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "permissions" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscribers" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "neighborhood" TEXT NOT NULL,
    "status" "SubscriberStatus" NOT NULL DEFAULT 'ACTIVE',
    "language" "Language" NOT NULL DEFAULT 'FR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscribers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "operator" "Operator" NOT NULL,
    "phone" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "source" "PaymentSource" NOT NULL DEFAULT 'API',
    "providerTxId" TEXT,
    "failureReason" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT,
    "providerEventId" TEXT,
    "type" TEXT NOT NULL,
    "fromStatus" "PaymentStatus",
    "toStatus" "PaymentStatus",
    "source" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'APPLIED',
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "paymentId" TEXT,
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_transactions" (
    "id" TEXT NOT NULL,
    "txId" TEXT NOT NULL,
    "merchantRef" TEXT NOT NULL,
    "operator" "Operator" NOT NULL,
    "amount" INTEGER NOT NULL,
    "phone" TEXT NOT NULL,
    "status" "ProviderTxStatus" NOT NULL DEFAULT 'PENDING',
    "plannedOutcome" "ProviderTxStatus" NOT NULL DEFAULT 'SUCCESS',
    "callbackUrl" TEXT,
    "webhookCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "provider_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_notifications" (
    "id" TEXT NOT NULL,
    "dedupKey" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "type" "SmsType" NOT NULL,
    "language" "Language" NOT NULL DEFAULT 'FR',
    "status" "SmsStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "paymentId" TEXT,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ussd_sessions" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "data" JSONB,
    "language" "Language" NOT NULL DEFAULT 'FR',
    "status" "UssdSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "steps" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "ussd_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ussd_logs" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "input" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ussd_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_runs" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'RUNNING',
    "trigger" TEXT NOT NULL,
    "triggeredBy" TEXT,
    "renCount" INTEGER NOT NULL DEFAULT 0,
    "providerCount" INTEGER NOT NULL DEFAULT 0,
    "comparedCount" INTEGER NOT NULL DEFAULT 0,
    "anomalyCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "reconciliation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_discrepancies" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "type" "DiscrepancyType" NOT NULL,
    "renAmount" INTEGER,
    "providerAmount" INTEGER,
    "date" TIMESTAMP(3) NOT NULL,
    "severity" "Severity" NOT NULL,
    "status" "ResolutionStatus" NOT NULL DEFAULT 'OPEN',
    "paymentId" TEXT,
    "providerTxId" TEXT,
    "note" TEXT,
    "resolutionNote" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_discrepancies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leak_reports" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "subscriberId" TEXT,
    "subscriberNumber" TEXT NOT NULL,
    "phone" TEXT,
    "type" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "LeakStatus" NOT NULL DEFAULT 'NEW',
    "comment" TEXT,
    "handledBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leak_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "userEmail" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "result" TEXT NOT NULL,
    "ip" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_roleId_idx" ON "users"("roleId");

-- CreateIndex
CREATE UNIQUE INDEX "subscribers_number_key" ON "subscribers"("number");

-- CreateIndex
CREATE INDEX "subscribers_phone_idx" ON "subscribers"("phone");

-- CreateIndex
CREATE INDEX "subscribers_lastName_firstName_idx" ON "subscribers"("lastName", "firstName");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_reference_key" ON "invoices"("reference");

-- CreateIndex
CREATE INDEX "invoices_status_dueDate_idx" ON "invoices"("status", "dueDate");

-- CreateIndex
CREATE INDEX "invoices_subscriberId_idx" ON "invoices"("subscriberId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_subscriberId_period_key" ON "invoices"("subscriberId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "payments_reference_key" ON "payments"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "payments_idempotencyKey_key" ON "payments"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "payments_providerTxId_key" ON "payments"("providerTxId");

-- CreateIndex
CREATE INDEX "payments_status_createdAt_idx" ON "payments"("status", "createdAt");

-- CreateIndex
CREATE INDEX "payments_invoiceId_idx" ON "payments"("invoiceId");

-- CreateIndex
CREATE INDEX "payments_subscriberId_createdAt_idx" ON "payments"("subscriberId", "createdAt");

-- CreateIndex
CREATE INDEX "payments_phone_createdAt_idx" ON "payments"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "payments_createdAt_idx" ON "payments"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_providerEventId_key" ON "payment_events"("providerEventId");

-- CreateIndex
CREATE INDEX "payment_events_paymentId_createdAt_idx" ON "payment_events"("paymentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_keys_key_key" ON "idempotency_keys"("key");

-- CreateIndex
CREATE INDEX "idempotency_keys_expiresAt_idx" ON "idempotency_keys"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "provider_transactions_txId_key" ON "provider_transactions"("txId");

-- CreateIndex
CREATE INDEX "provider_transactions_merchantRef_idx" ON "provider_transactions"("merchantRef");

-- CreateIndex
CREATE INDEX "provider_transactions_createdAt_idx" ON "provider_transactions"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "sms_notifications_dedupKey_key" ON "sms_notifications"("dedupKey");

-- CreateIndex
CREATE INDEX "sms_notifications_status_createdAt_idx" ON "sms_notifications"("status", "createdAt");

-- CreateIndex
CREATE INDEX "sms_notifications_paymentId_idx" ON "sms_notifications"("paymentId");

-- CreateIndex
CREATE INDEX "sms_notifications_to_idx" ON "sms_notifications"("to");

-- CreateIndex
CREATE UNIQUE INDEX "ussd_sessions_sessionId_key" ON "ussd_sessions"("sessionId");

-- CreateIndex
CREATE INDEX "ussd_sessions_phone_startedAt_idx" ON "ussd_sessions"("phone", "startedAt");

-- CreateIndex
CREATE INDEX "ussd_logs_sessionId_createdAt_idx" ON "ussd_logs"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "ussd_logs_createdAt_idx" ON "ussd_logs"("createdAt");

-- CreateIndex
CREATE INDEX "reconciliation_runs_date_idx" ON "reconciliation_runs"("date");

-- CreateIndex
CREATE INDEX "reconciliation_runs_startedAt_idx" ON "reconciliation_runs"("startedAt");

-- CreateIndex
CREATE INDEX "reconciliation_discrepancies_runId_idx" ON "reconciliation_discrepancies"("runId");

-- CreateIndex
CREATE INDEX "reconciliation_discrepancies_status_severity_idx" ON "reconciliation_discrepancies"("status", "severity");

-- CreateIndex
CREATE INDEX "reconciliation_discrepancies_reference_idx" ON "reconciliation_discrepancies"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "leak_reports_reference_key" ON "leak_reports"("reference");

-- CreateIndex
CREATE INDEX "leak_reports_status_createdAt_idx" ON "leak_reports"("status", "createdAt");

-- CreateIndex
CREATE INDEX "leak_reports_subscriberNumber_idx" ON "leak_reports"("subscriberNumber");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_userId_idx" ON "audit_logs"("userId");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_notifications" ADD CONSTRAINT "sms_notifications_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_discrepancies" ADD CONSTRAINT "reconciliation_discrepancies_runId_fkey" FOREIGN KEY ("runId") REFERENCES "reconciliation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leak_reports" ADD CONSTRAINT "leak_reports_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================================================
-- Garanties d'intégrité financière (non exprimables dans Prisma)
-- ============================================================

-- 1) Un seul paiement "actif" (CREATED, PENDING ou SUCCESS) par facture :
--    la base elle-même interdit le double débit, même si deux requêtes arrivent en parallèle.
CREATE UNIQUE INDEX "payments_one_active_per_invoice"
  ON "payments" ("invoiceId")
  WHERE "status" IN ('CREATED', 'PENDING', 'SUCCESS');

-- 2) Montants strictement positifs (entiers FCFA)
ALTER TABLE "payments"            ADD CONSTRAINT "payments_amount_positive"   CHECK ("amount" > 0);
ALTER TABLE "invoices"            ADD CONSTRAINT "invoices_amount_positive"   CHECK ("amount" > 0);
ALTER TABLE "provider_transactions" ADD CONSTRAINT "provider_tx_amount_positive" CHECK ("amount" > 0);

-- 3) Une facture marquée PAID doit avoir une date de paiement
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_paid_has_date"
  CHECK ("status" <> 'PAID' OR "paidAt" IS NOT NULL);

-- 4) Un paiement SUCCESS doit avoir une date de confirmation
ALTER TABLE "payments" ADD CONSTRAINT "payments_success_has_confirmation"
  CHECK ("status" <> 'SUCCESS' OR "confirmedAt" IS NOT NULL);

-- 5) Séquences pour références lisibles et clés d'idempotence serveur
CREATE SEQUENCE "payment_ref_seq" START 1;
CREATE SEQUENCE "leak_ref_seq" START 1;
