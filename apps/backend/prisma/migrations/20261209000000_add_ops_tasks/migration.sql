-- Ops tasks: the Super Admin team's to-do board (To do / Doing / Done). Additive only.
CREATE TABLE IF NOT EXISTS platform_ops_tasks (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  details       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'TODO',
  priority      TEXT NOT NULL DEFAULT 'NORMAL',
  source        TEXT NOT NULL DEFAULT 'MANUAL',
  "restaurantId" TEXT,
  "assigneeId"  TEXT,
  "dueAt"       TIMESTAMP(3),
  "createdBy"   TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "doneAt"      TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS platform_ops_tasks_status_idx ON platform_ops_tasks (status);
CREATE INDEX IF NOT EXISTS platform_ops_tasks_restaurant_idx ON platform_ops_tasks ("restaurantId");
