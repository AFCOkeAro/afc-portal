-- Suite 184: badge room name and room template toggle (0250).
\i services/directus/schema/migrations/20261221_0250_badge_room_details.sql
\i services/directus/schema/migrations/20261221_0250_badge_room_details.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_jobs'
        AND column_name = 'room_name'),
    'badge_room_details', 'event_print_jobs.room_name exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_print_jobs', 'room_name', 'INSERT')
    AND has_column_privilege('directus_app', 'event_print_jobs', 'room_name', 'UPDATE'),
    'badge_room_details', 'directus_app can insert/update job room_name');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'show_room' AND is_nullable = 'NO'
        AND column_default = 'true'),
    'badge_room_details', 'event_print_templates.show_room defaults to true');
END $$;
