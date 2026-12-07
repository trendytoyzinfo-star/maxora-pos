-- Announcements: Super Admin writes a message, restaurants see it as a banner in their app.
-- Additive only: no existing data is changed.

CREATE TABLE "platform_announcements" (
  "id"            TEXT NOT NULL,
  "title"         TEXT NOT NULL,
  "body"          TEXT NOT NULL,
  "severity"      TEXT NOT NULL DEFAULT 'INFO',
  "audience"      TEXT NOT NULL DEFAULT 'ALL',
  "planIds"       TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "restaurantIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  -- Stored status is only DRAFT or PUBLISHED. Scheduled, live and expired are worked out from the dates.
  "status"        TEXT NOT NULL DEFAULT 'DRAFT',
  "startsAt"      TIMESTAMP(3),
  "endsAt"        TIMESTAMP(3),
  "publishedAt"   TIMESTAMP(3),
  "expiredAt"     TIMESTAMP(3),
  "createdBy"     TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_announcements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "platform_announcements_severity_check" CHECK ("severity" IN ('INFO','WARNING','CRITICAL')),
  CONSTRAINT "platform_announcements_audience_check" CHECK ("audience" IN ('ALL','PLAN','RESTAURANTS')),
  CONSTRAINT "platform_announcements_status_check" CHECK ("status" IN ('DRAFT','PUBLISHED'))
);
CREATE INDEX "platform_announcements_status_idx" ON "platform_announcements"("status", "startsAt");

-- A user who closes a banner does not see it again. CRITICAL banners cannot be closed.
CREATE TABLE "platform_announcement_dismissals" (
  "announcementId" TEXT NOT NULL,
  "userId"         TEXT NOT NULL,
  "dismissedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_announcement_dismissals_pkey" PRIMARY KEY ("announcementId", "userId"),
  CONSTRAINT "platform_announcement_dismissals_fkey" FOREIGN KEY ("announcementId")
    REFERENCES "platform_announcements"("id") ON DELETE CASCADE
);
