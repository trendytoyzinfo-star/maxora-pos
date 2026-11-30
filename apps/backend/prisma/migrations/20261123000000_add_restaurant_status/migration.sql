-- Add platform-managed status fields to the restaurants table.
-- Additive only: does not modify any existing column or drop anything.
-- Existing restaurants are defaulted to ACTIVE status.

-- Status enum for platform-managed restaurant lifecycle
CREATE TYPE "RestaurantStatus" AS ENUM (
  'TRIAL',
  'ACTIVE',
  'SUSPENDED',
  'DELETED'
);

-- Extend the restaurants table with platform fields
ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "status"        "RestaurantStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "suspendedAt"   TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "suspendReason" TEXT,
  ADD COLUMN IF NOT EXISTS "deletedAt"     TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "planId"        TEXT,
  ADD COLUMN IF NOT EXISTS "notes"         TEXT;

-- Index for fast status filtering in the platform admin list
CREATE INDEX IF NOT EXISTS "restaurants_status_idx" ON "restaurants" ("status");
