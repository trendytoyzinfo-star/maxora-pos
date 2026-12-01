-- Support access (a platform admin looks at a restaurant, read-only, time-limited).
-- Additive only: no existing data is changed.

CREATE TABLE "support_access_sessions" (
  "id"             TEXT NOT NULL,
  "platformUserId" TEXT NOT NULL,
  "restaurantId"   TEXT NOT NULL,
  "asUserId"       TEXT NOT NULL,
  "reason"         TEXT NOT NULL,
  "mode"           TEXT NOT NULL DEFAULT 'READ_ONLY',
  "ip"             TEXT,
  "startedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt"      TIMESTAMP(3) NOT NULL,
  "endedAt"        TIMESTAMP(3),
  "endedReason"    TEXT,

  CONSTRAINT "support_access_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "support_access_sessions_restaurantId_idx" ON "support_access_sessions"("restaurantId");
CREATE INDEX "support_access_sessions_platformUserId_idx" ON "support_access_sessions"("platformUserId");
CREATE INDEX "support_access_sessions_startedAt_idx" ON "support_access_sessions"("startedAt");
