-- Restaurant owners and staff can raise tickets and send feedback; Maxora staff reply.
-- Additive only: existing rows keep working (they count as created by Maxora staff).

ALTER TABLE "platform_tickets"
  ADD COLUMN "requesterId"   TEXT,
  ADD COLUMN "requesterName" TEXT,
  ADD COLUMN "source"        TEXT NOT NULL DEFAULT 'PLATFORM';
CREATE INDEX "platform_tickets_requesterId_idx" ON "platform_tickets"("requesterId");

ALTER TABLE "platform_ticket_messages"
  ADD COLUMN "authorType" TEXT NOT NULL DEFAULT 'PLATFORM',
  ADD COLUMN "authorName" TEXT;

ALTER TABLE "platform_feedback"
  ADD COLUMN "senderId"    TEXT,
  ADD COLUMN "senderName"  TEXT,
  ADD COLUMN "source"      TEXT NOT NULL DEFAULT 'PLATFORM',
  ADD COLUMN "reply"       TEXT,
  ADD COLUMN "repliedAt"   TIMESTAMP(3),
  ADD COLUMN "repliedById" TEXT;
CREATE INDEX "platform_feedback_senderId_idx" ON "platform_feedback"("senderId");
