-- SaaS plans and trial tracking. Additive only: no existing data is changed.
-- Restaurants without a plan ("planId" IS NULL) have no limits.

CREATE TABLE "saas_plans" (
  "id"              TEXT NOT NULL,
  "name"            TEXT NOT NULL,
  "monthlyPriceInr" INTEGER NOT NULL DEFAULT 0,
  "maxBranches"     INTEGER,
  "maxStaff"        INTEGER,
  "maxTables"       INTEGER,
  "trialDays"       INTEGER NOT NULL DEFAULT 0,
  "active"          BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "saas_plans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "saas_plans_name_key" ON "saas_plans"("name");

ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3);
