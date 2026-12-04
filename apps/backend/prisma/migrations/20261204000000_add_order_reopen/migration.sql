-- Reopening a paid bill: the restaurant's trading-day start, and the ledger of reopens. Adds only; nothing existing is touched.
ALTER TABLE "restaurants" ADD COLUMN "salesDayStartMinutes" INTEGER NOT NULL DEFAULT 180;

CREATE TABLE "order_reopens" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_reopens_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "order_reopens_orderId_idx" ON "order_reopens"("orderId");
CREATE INDEX "order_reopens_branchId_createdAt_idx" ON "order_reopens"("branchId", "createdAt");
