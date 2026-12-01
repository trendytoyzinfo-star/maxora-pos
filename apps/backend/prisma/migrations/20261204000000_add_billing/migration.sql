-- SaaS collections (manual billing). Additive only: no existing data is changed.
-- All money is stored as integer paise.

ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "billingStatus" TEXT NOT NULL DEFAULT 'CURRENT';

-- One row per financial year. Incremented inside the invoice-issuing
-- transaction, so numbers are gapless (a rolled-back invoice gives its number back).
CREATE TABLE "saas_invoice_counters" (
  "fy"     TEXT NOT NULL,
  "lastNo" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "saas_invoice_counters_pkey" PRIMARY KEY ("fy")
);

CREATE TABLE "saas_invoices" (
  "id"                TEXT NOT NULL,
  "number"            TEXT NOT NULL,
  "restaurantId"      TEXT NOT NULL,
  "planName"          TEXT,
  "periodStart"       TIMESTAMP(3) NOT NULL,
  "periodEnd"         TIMESTAMP(3) NOT NULL,
  "subtotalPaise"     INTEGER NOT NULL,
  "cgstPaise"         INTEGER NOT NULL DEFAULT 0,
  "sgstPaise"         INTEGER NOT NULL DEFAULT 0,
  "igstPaise"         INTEGER NOT NULL DEFAULT 0,
  "totalPaise"        INTEGER NOT NULL,
  "paidPaise"         INTEGER NOT NULL DEFAULT 0,
  "gstApplied"        BOOLEAN NOT NULL DEFAULT TRUE,
  "status"            TEXT NOT NULL DEFAULT 'ISSUED',
  "customerName"      TEXT NOT NULL,
  "customerGstin"     TEXT,
  "customerStateCode" TEXT,
  "supplierName"      TEXT,
  "supplierGstin"     TEXT,
  "supplierAddress"   TEXT,
  "issuedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt"             TIMESTAMP(3) NOT NULL,
  "paidAt"            TIMESTAMP(3),
  "voidedAt"          TIMESTAMP(3),
  "voidReason"        TEXT,
  "createdBy"         TEXT,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "saas_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "saas_invoices_status_check" CHECK ("status" IN ('ISSUED','PAID','VOID')),
  CONSTRAINT "saas_invoices_paid_check" CHECK ("paidPaise" >= 0 AND "paidPaise" <= "totalPaise")
);
CREATE UNIQUE INDEX "saas_invoices_number_key" ON "saas_invoices"("number");
CREATE INDEX "saas_invoices_restaurantId_idx" ON "saas_invoices"("restaurantId");
CREATE INDEX "saas_invoices_status_dueAt_idx" ON "saas_invoices"("status", "dueAt");
-- One live invoice per restaurant per billing period.
CREATE UNIQUE INDEX "saas_invoices_one_per_period" ON "saas_invoices"("restaurantId", "periodStart") WHERE "status" <> 'VOID';

CREATE TABLE "saas_payments" (
  "id"          TEXT NOT NULL,
  "invoiceId"   TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "method"      TEXT NOT NULL,
  "reference"   TEXT,
  "receivedAt"  TIMESTAMP(3) NOT NULL,
  "recordedBy"  TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "saas_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "saas_payments_amount_check" CHECK ("amountPaise" > 0),
  CONSTRAINT "saas_payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "saas_invoices"("id") ON DELETE RESTRICT
);
CREATE INDEX "saas_payments_invoiceId_idx" ON "saas_payments"("invoiceId");
CREATE INDEX "saas_payments_receivedAt_idx" ON "saas_payments"("receivedAt");
