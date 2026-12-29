-- 0226: daily reminder delivery idempotency (Dec 2026).
--
-- One digest per branch per day; a cron retry or duplicate run must not
-- re-send the same reminders to the same branch's pastor/zonal audience.

CREATE TABLE IF NOT EXISTS daily_reminder_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_date date NOT NULL,
  branch uuid NOT NULL,
  item_key text NOT NULL DEFAULT 'digest',
  sent_count integer NOT NULL DEFAULT 0,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reminder_date, branch, item_key)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON daily_reminder_deliveries TO directus_app';
  END IF;
END $$;
