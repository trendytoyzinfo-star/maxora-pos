-- Ready-made menus restaurants can import with one click.
CREATE TABLE "platform_menu_templates" (
  "id"            TEXT NOT NULL,
  "name"          TEXT NOT NULL,
  "cuisine"       TEXT NOT NULL DEFAULT '',
  "description"   TEXT NOT NULL DEFAULT '',
  "categories"    JSONB NOT NULL DEFAULT '[]',
  "status"        TEXT NOT NULL DEFAULT 'DRAFT',
  "publishedAt"   TIMESTAMP(3),
  "createdById"   TEXT,
  "createdByName" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_menu_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_menu_templates_name_key" ON "platform_menu_templates"(LOWER("name"));

CREATE TABLE "platform_menu_template_imports" (
  "id"           TEXT NOT NULL,
  "templateId"   TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "branchId"     TEXT NOT NULL,
  "userId"       TEXT,
  "categories"   INTEGER NOT NULL DEFAULT 0,
  "items"        INTEGER NOT NULL DEFAULT 0,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_menu_template_imports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_menu_template_imports_template_idx" ON "platform_menu_template_imports"("templateId");

-- One decision per menu photo. A changed photo has a different address, so it is reviewed again.
CREATE TABLE "platform_photo_reviews" (
  "id"             TEXT NOT NULL,
  "menuItemId"     TEXT NOT NULL,
  "restaurantId"   TEXT NOT NULL,
  "imageUrl"       TEXT NOT NULL,
  "itemName"       TEXT NOT NULL DEFAULT '',
  "status"         TEXT NOT NULL,
  "reason"         TEXT,
  "reviewedById"   TEXT,
  "reviewedByName" TEXT,
  "reviewedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ownerSeenAt"    TIMESTAMP(3),
  CONSTRAINT "platform_photo_reviews_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_photo_reviews_item_photo_key" ON "platform_photo_reviews"("menuItemId", "imageUrl");
CREATE INDEX "platform_photo_reviews_status_idx" ON "platform_photo_reviews"("status", "reviewedAt");
CREATE INDEX "platform_photo_reviews_restaurant_idx" ON "platform_photo_reviews"("restaurantId", "status");

-- Photos already on menus before this feature are not queued; only photos added or changed from now on.
INSERT INTO "platform_settings" ("key", "value", "updatedAt")
VALUES ('moderation', jsonb_build_object('since', to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
