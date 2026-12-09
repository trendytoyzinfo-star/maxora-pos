-- Guides written by the Maxora team and shown to restaurants in Help and feedback.
CREATE TABLE "platform_help_articles" (
  "id"            TEXT NOT NULL,
  "title"         TEXT NOT NULL,
  "slug"          TEXT NOT NULL,
  "category"      TEXT NOT NULL DEFAULT 'General',
  "summary"       TEXT NOT NULL DEFAULT '',
  "body"          TEXT NOT NULL,
  "status"        TEXT NOT NULL DEFAULT 'DRAFT',
  "sortOrder"     INTEGER NOT NULL DEFAULT 100,
  "publishedAt"   TIMESTAMP(3),
  "createdById"   TEXT,
  "createdByName" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_help_articles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_help_articles_slug_key" ON "platform_help_articles"("slug");
CREATE INDEX "platform_help_articles_status_idx" ON "platform_help_articles"("status", "category", "sortOrder");
