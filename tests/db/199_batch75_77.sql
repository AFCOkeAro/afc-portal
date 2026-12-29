-- Suite 199: batch 75-77 migrations (0269-0272 schema + rollbacks).
-- 0268 is a data reconciliation; its idempotent apply is exercised by the
-- runner's migration pass and this suite reapplies it harmlessly.

\i services/directus/schema/migrations/20261223_0268_department_leadership_reconcile.sql
\i services/directus/schema/migrations/20261223_0269_celebrations_new_birth.sql
\i services/directus/schema/migrations/20261223_0270_outreach_locations_status_and_categories.sql
\i services/directus/schema/migrations/20261223_0271_avs_quarterly_reports.sql
\i services/directus/schema/migrations/20261223_0272_task_template_overrides.sql

\i services/directus/schema/migrations/20261223_0269_celebrations_new_birth.sql
\i services/directus/schema/migrations/20261223_0270_outreach_locations_status_and_categories.sql
\i services/directus/schema/migrations/20261223_0271_avs_quarterly_reports.sql
\i services/directus/schema/migrations/20261223_0272_task_template_overrides.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'celebrations_type_check'
        AND pg_get_constraintdef(oid) LIKE '%new_birth%'
    ),
    'batch75_77', 'celebrations type check accepts new_birth');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'outreach_locations'
        AND column_name = 'status'
        AND data_type = 'text'
        AND is_nullable = 'NO'
    ),
    'batch75_77', 'outreach_locations.status exists');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'outreach_locations_category_check'
        AND pg_get_constraintdef(oid) LIKE '%primary_secondary%'
        AND pg_get_constraintdef(oid) LIKE '%nursery_primary%'
        AND pg_get_constraintdef(oid) LIKE '%nursery_only%'
    ),
    'batch75_77', 'outreach category check carries the new school categories');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'outreach_locations', 'status', 'SELECT')
    AND has_column_privilege('directus_app', 'outreach_locations', 'status', 'INSERT')
    AND has_column_privilege('directus_app', 'outreach_locations', 'status', 'UPDATE'),
    'batch75_77', 'directus_app can read and write outreach status');

  PERFORM test_support.assert_true(
    to_regclass('public.avs_quarterly_reports') IS NOT NULL,
    'batch75_77', 'avs_quarterly_reports table exists');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'avs_quarterly_reports_scope_period_key'
    ),
    'batch75_77', 'avs quarterly report scope/period uniqueness exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'avs_quarterly_reports', 'SELECT')
    AND has_column_privilege('directus_app', 'avs_quarterly_reports', 'challenges', 'INSERT')
    AND has_column_privilege('directus_app', 'avs_quarterly_reports', 'victory_testimony', 'UPDATE'),
    'batch75_77', 'directus_app can manage AVS quarterly narratives');

  PERFORM test_support.assert_true(
    to_regclass('public.task_template_overrides') IS NOT NULL,
    'batch75_77', 'task_template_overrides table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'task_template_overrides', 'SELECT')
    AND has_column_privilege('directus_app', 'task_template_overrides', 'steps', 'INSERT')
    AND has_column_privilege('directus_app', 'task_template_overrides', 'label', 'UPDATE'),
    'batch75_77', 'directus_app can manage checklist overrides');
END $$;

-- Empty rollbacks remove the new tables/columns, then forward files restore.
\i services/directus/schema/migrations/rollback/20261223_0272_task_template_overrides.down.sql
\i services/directus/schema/migrations/rollback/20261223_0271_avs_quarterly_reports.down.sql
\i services/directus/schema/migrations/rollback/20261223_0270_outreach_locations_status_and_categories.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.task_template_overrides') IS NULL,
    'batch75_77', 'rollback removes task_template_overrides');
  PERFORM test_support.assert_true(
    to_regclass('public.avs_quarterly_reports') IS NULL,
    'batch75_77', 'rollback removes avs_quarterly_reports');
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'outreach_locations'
        AND column_name = 'status'
    ),
    'batch75_77', 'rollback removes outreach status column');
END $$;

\i services/directus/schema/migrations/20261223_0270_outreach_locations_status_and_categories.sql
\i services/directus/schema/migrations/20261223_0271_avs_quarterly_reports.sql
\i services/directus/schema/migrations/20261223_0272_task_template_overrides.sql
