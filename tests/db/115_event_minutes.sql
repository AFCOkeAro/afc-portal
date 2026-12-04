-- Suite 115: event planning minutes (0116).
\i services/directus/schema/migrations/20261204_0116_event_minutes.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'event_minutes'
    ),
    'planning', '115.1: event minutes table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'event_minutes', 'INSERT')
      AND has_table_privilege('directus_app', 'event_minutes', 'UPDATE')
      AND has_table_privilege('directus_app', 'event_minutes', 'SELECT'),
    'planning', '115.1: the app can save and read minutes');
END
$$;
