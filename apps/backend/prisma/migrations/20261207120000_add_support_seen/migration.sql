-- Remembers, per restaurant user, how far they have read replies from Maxora support.
CREATE TABLE "platform_support_seen" (
  "userId" TEXT NOT NULL,
  "seenAt" TIMESTAMP(3) NOT NULL DEFAULT '1970-01-01 00:00:00',
  CONSTRAINT "platform_support_seen_pkey" PRIMARY KEY ("userId")
);
