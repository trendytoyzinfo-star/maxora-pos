-- Additive migration for Part 1: POS order-to-bill flow & complimentary bills

ALTER TABLE "orders"
  ADD COLUMN "sentToKitchenAt" TIMESTAMP(3),
  ADD COLUMN "isComplimentary" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "complimentaryReason" TEXT,
  ADD COLUMN "complimentaryNote" TEXT,
  ADD COLUMN "complimentaryApprovedById" TEXT,
  ADD COLUMN "complimentaryValue" DECIMAL(12,2);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_complimentaryApprovedById_fkey"
  FOREIGN KEY ("complimentaryApprovedById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "orders_branchId_isComplimentary_billedAt_idx"
  ON "orders"("branchId", "isComplimentary", "billedAt");
