-- Suite 174: badge template columns are insertable/updatable by directus_app (0229).
CREATE TABLE IF NOT EXISTS event_print_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event uuid NOT NULL,
  branch_name text,
  team_name text
);
\i services/directus/schema/migrations/20261219_0229_event_print_jobs_badge_grants.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_print_jobs', 'branch_name', 'INSERT'),
    'event_print_jobs_badge_grants', 'directus_app can insert branch_name');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_print_jobs', 'team_name', 'INSERT'),
    'event_print_jobs_badge_grants', 'directus_app can insert team_name');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_print_jobs', 'branch_name', 'UPDATE'),
    'event_print_jobs_badge_grants', 'directus_app can update branch_name');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_print_jobs', 'team_name', 'UPDATE'),
    'event_print_jobs_badge_grants', 'directus_app can update team_name');
END $$;
