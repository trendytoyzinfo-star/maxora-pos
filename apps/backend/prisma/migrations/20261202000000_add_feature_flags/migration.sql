-- Feature flags. Additive only: no existing data is changed.
-- A flag has a platform-wide default; a restaurant may override it.
-- No override row = the restaurant follows the default.

CREATE TABLE "feature_flags" (
  "key"            TEXT NOT NULL,
  "name"           TEXT NOT NULL,
  "description"    TEXT NOT NULL DEFAULT '',
  "defaultEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "restaurant_feature_flags" (
  "restaurantId" TEXT NOT NULL,
  "flagKey"      TEXT NOT NULL,
  "enabled"      BOOLEAN NOT NULL,
  "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "restaurant_feature_flags_pkey" PRIMARY KEY ("restaurantId", "flagKey"),
  CONSTRAINT "restaurant_feature_flags_flagKey_fkey"
    FOREIGN KEY ("flagKey") REFERENCES "feature_flags"("key") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "restaurant_feature_flags_flagKey_idx" ON "restaurant_feature_flags"("flagKey");
