-- Step 8: launch safety. Additive only, no existing data is changed.
ALTER TABLE "users" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "auth_lockouts" (
    "key" TEXT NOT NULL,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "auth_lockouts_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "auth_lockouts_lockedUntil_idx" ON "auth_lockouts"("lockedUntil");
