-- Suite 172: explicit youth-only event audience (0227).
\i services/directus/schema/migrations/20261219_0227_event_audience.sql
\i services/directus/schema/migrations/20261219_0227_event_audience.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='events'
        AND column_name='audience' AND is_nullable='NO'),
    'event_audience', 'events.audience exists and is required');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','events','audience','UPDATE'),
    'event_audience', 'directus_app can update events.audience');
END $$;
