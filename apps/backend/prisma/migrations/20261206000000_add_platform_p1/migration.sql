-- Platform admin: support tickets, feedback, onboarding notes and global settings.
-- Additive only: no existing data is changed.

CREATE TABLE "platform_tickets" (
  "id"           TEXT NOT NULL,
  "number"       SERIAL NOT NULL,
  "restaurantId" TEXT,
  "subject"      TEXT NOT NULL,
  "status"       TEXT NOT NULL DEFAULT 'OPEN',
  "priority"     TEXT NOT NULL DEFAULT 'NORMAL',
  "assigneeId"   TEXT,
  "createdById"  TEXT,
  "resolution"   TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt"   TIMESTAMP(3),
  CONSTRAINT "platform_tickets_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_tickets_status_idx" ON "platform_tickets"("status");
CREATE INDEX "platform_tickets_restaurantId_idx" ON "platform_tickets"("restaurantId");
CREATE INDEX "platform_tickets_assigneeId_idx" ON "platform_tickets"("assigneeId");

CREATE TABLE "platform_ticket_messages" (
  "id"        TEXT NOT NULL,
  "ticketId"  TEXT NOT NULL,
  "authorId"  TEXT,
  "kind"      TEXT NOT NULL DEFAULT 'REPLY',
  "body"      TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_ticket_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "platform_ticket_messages_ticketId_fkey" FOREIGN KEY ("ticketId")
    REFERENCES "platform_tickets"("id") ON DELETE CASCADE
);
CREATE INDEX "platform_ticket_messages_ticketId_idx" ON "platform_ticket_messages"("ticketId");

CREATE TABLE "platform_feedback" (
  "id"           TEXT NOT NULL,
  "restaurantId" TEXT,
  "type"         TEXT NOT NULL DEFAULT 'IDEA',
  "rating"       INTEGER,
  "message"      TEXT NOT NULL,
  "status"       TEXT NOT NULL DEFAULT 'NEW',
  "ticketId"     TEXT,
  "createdById"  TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_feedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_feedback_status_idx" ON "platform_feedback"("status");
CREATE INDEX "platform_feedback_restaurantId_idx" ON "platform_feedback"("restaurantId");

CREATE TABLE "platform_onboarding_notes" (
  "restaurantId" TEXT NOT NULL,
  "note"         TEXT NOT NULL,
  "updatedById"  TEXT,
  "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_onboarding_notes_pkey" PRIMARY KEY ("restaurantId")
);

CREATE TABLE "platform_settings" (
  "key"         TEXT NOT NULL,
  "value"       JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);
