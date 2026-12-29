-- Suite: AVS weekly public secretary name column (migration 0296).
CREATE TABLE IF NOT EXISTS directus_fields (
  collection text NOT NULL,
  field text NOT NULL
);
\i services/directus/schema/migrations/20261229_0296_avs_weekly_public.sql
\i services/directus/schema/migrations/20261229_0296_avs_weekly_public.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'outreach_weekly_reports'
        AND column_name = 'secretary_name'
    ),
    'batch124', '0296 adds secretary_name to outreach_weekly_reports');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.outreach_weekly_reports', 'secretary_name', 'INSERT')
    AND has_column_privilege('directus_app', 'public.outreach_weekly_reports', 'secretary_name', 'UPDATE'),
    'batch124', 'directus_app has secretary_name grants');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM directus_fields
      WHERE collection = 'outreach_weekly_reports' AND field = 'secretary_name'
    ),
    'batch124', 'directus_fields carries secretary_name metadata');
END $$;

DROP TABLE IF EXISTS directus_fields;
