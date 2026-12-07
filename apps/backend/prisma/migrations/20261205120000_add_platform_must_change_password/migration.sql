-- Accounts created by a Super Admin start with a temporary password that must be changed at first sign-in.
ALTER TABLE "platform_users" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
