-- Runbooks: what to do when something goes wrong, with version history and drill records.
CREATE TABLE "platform_runbooks" (
  "id"            TEXT NOT NULL,
  "title"         TEXT NOT NULL,
  "category"      TEXT NOT NULL DEFAULT 'General',
  "summary"       TEXT NOT NULL DEFAULT '',
  "steps"         JSONB NOT NULL DEFAULT '[]',
  "version"       INTEGER NOT NULL DEFAULT 1,
  "status"        TEXT NOT NULL DEFAULT 'ACTIVE',
  "lastDrillAt"   TIMESTAMP(3),
  "createdById"   TEXT,
  "createdByName" TEXT,
  "updatedById"   TEXT,
  "updatedByName" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_runbooks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_runbooks_title_key" ON "platform_runbooks"(LOWER("title"));

CREATE TABLE "platform_runbook_versions" (
  "id"          TEXT NOT NULL,
  "runbookId"   TEXT NOT NULL,
  "version"     INTEGER NOT NULL,
  "title"       TEXT NOT NULL,
  "category"    TEXT NOT NULL,
  "summary"     TEXT NOT NULL DEFAULT '',
  "steps"       JSONB NOT NULL DEFAULT '[]',
  "changeNote"  TEXT NOT NULL DEFAULT '',
  "savedById"   TEXT,
  "savedByName" TEXT,
  "savedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_runbook_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_runbook_versions_rb_ver_key" ON "platform_runbook_versions"("runbookId", "version");

CREATE TABLE "platform_runbook_drills" (
  "id"             TEXT NOT NULL,
  "runbookId"      TEXT NOT NULL,
  "runbookVersion" INTEGER NOT NULL,
  "drilledAt"      TIMESTAMP(3) NOT NULL,
  "result"         TEXT NOT NULL,
  "notes"          TEXT NOT NULL DEFAULT '',
  "minutes"        INTEGER,
  "byId"           TEXT,
  "byName"         TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_runbook_drills_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_runbook_drills_rb_idx" ON "platform_runbook_drills"("runbookId", "drilledAt");

-- Three starter runbooks. They are a first draft to adjust to how you really run things.
INSERT INTO "platform_runbooks" ("id", "title", "category", "summary", "steps", "createdByName", "updatedByName") VALUES
('rb-printer-offline', 'Printer offline', 'Printers and devices', 'A restaurant says the kitchen or bill printer is not printing.',
 '[{"text":"Open Devices and printers in the admin panel and find the restaurant''s branch printer.","detail":"Check if it shows Print failures or No address set."},
   {"text":"Ask: is the printer switched on, has paper, and is its light green?","detail":"Most cases are power, paper or a loose cable."},
   {"text":"Network printer: ask them to print the printer''s own test slip and read the IP address. Compare it with the IP saved in the app.","detail":"A router restart often changes the IP. Ask them to give the printer a fixed IP."},
   {"text":"USB printer: check the cable and that the POS computer shows the printer.","detail":""},
   {"text":"Ask them to send a test kitchen ticket from the app.","detail":""},
   {"text":"Still failing: note the error from Devices and printers, raise a ticket for the engineers, and tell the restaurant they can write the order by hand meanwhile.","detail":""},
   {"text":"After it is fixed, reply to the restaurant''s ticket and mark it resolved.","detail":""}]'::jsonb, 'Maxora (starter)', 'Maxora (starter)'),
('rb-payment-failed', 'Payment failed', 'Payments', 'A customer paid but the order shows unpaid, or a gateway payment failed.',
 '[{"text":"Get the restaurant name, order number, amount and time of the payment.","detail":""},
   {"text":"Open Integrations, then Overview. Look at Gateway payments to review and the gateway''s error count.","detail":"Needs review means money was taken but the order could not be settled."},
   {"text":"Open Connections, find the restaurant''s gateway. Is it switched on, and is the last test OK? Is it in Live mode?","detail":"A restaurant still in Test mode will not take real money."},
   {"text":"If the gateway shows an error, ask the owner to re-enter the keys from their gateway dashboard.","detail":"Never ask for keys in a ticket or chat."},
   {"text":"Check Webhook failures for the restaurant in the last 24 hours.","detail":""},
   {"text":"If money was taken but the order is open: do not refund yet. Confirm the payment in the gateway dashboard, then ask the engineers to settle the order.","detail":""},
   {"text":"Tell the restaurant what you found and when to expect the fix. Write it in the ticket.","detail":""}]'::jsonb, 'Maxora (starter)', 'Maxora (starter)'),
('rb-data-restore', 'Data restore', 'Data and backups', 'Data was deleted by mistake or the database must be brought back from a backup.',
 '[{"text":"Stop. Do not run anything on the database yet. Tell the Super Admin straight away.","detail":""},
   {"text":"Write down what is missing: restaurant, what kind of data, when it was last seen correct.","detail":""},
   {"text":"Find the newest backup from before the problem and note its date and time.","detail":"Confirm where backups are kept before the day you need them."},
   {"text":"Restore the backup into a separate test database first, never straight onto the live one.","detail":""},
   {"text":"Check the restored data with the restaurant''s owner: the missing records are there and look right.","detail":""},
   {"text":"Copy only the missing records back, or schedule a short downtime for a full restore. Tell the restaurant before you start.","detail":""},
   {"text":"After the restore: check orders, menu and logins, then record what happened and what will stop it happening again.","detail":""}]'::jsonb, 'Maxora (starter)', 'Maxora (starter)')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "platform_runbook_versions" ("id", "runbookId", "version", "title", "category", "summary", "steps", "changeNote", "savedByName")
SELECT 'v-' || "id" || '-1', "id", 1, "title", "category", "summary", "steps", 'Starter version', 'Maxora (starter)' FROM "platform_runbooks"
WHERE "id" IN ('rb-printer-offline', 'rb-payment-failed', 'rb-data-restore')
ON CONFLICT ("id") DO NOTHING;
