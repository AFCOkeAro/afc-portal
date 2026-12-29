-- 0296: secretary display name on public/Telegram AVS weekly reports.
--
-- Public and Telegram secretaries may not have a people record selected;
-- store the typed/Telegram name beside the optional secretary_person link.
-- Idempotent. Rollback: rollback/20261229_0296_avs_weekly_public.down.sql

ALTER TABLE outreach_weekly_reports
  ADD COLUMN IF NOT EXISTS secretary_name text;

COMMENT ON COLUMN outreach_weekly_reports.secretary_name IS
  'Secretary name typed on the public form or taken from the linked Telegram profile (0296).';

GRANT SELECT (secretary_name),
      INSERT (secretary_name),
      UPDATE (secretary_name)
  ON outreach_weekly_reports TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'outreach_weekly_reports', 'secretary_name'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = 'outreach_weekly_reports' AND df.field = 'secretary_name'
  );
END $$;
