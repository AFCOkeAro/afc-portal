-- Rollback for 0296 secretary_name on outreach_weekly_reports.
ALTER TABLE outreach_weekly_reports
  DROP COLUMN IF EXISTS secretary_name;
