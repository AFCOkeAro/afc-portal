-- Suite 114: hybrid events, session links, teams and guidelines (0115).
\i services/directus/schema/migrations/20261203_0108_event_mode.sql
\i services/directus/schema/migrations/20261204_0115_hybrid_teams_guidelines.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    pg_get_constraintdef((
      SELECT oid FROM pg_constraint WHERE conname = 'events_event_mode_check'
    )) LIKE '%hybrid%',
    'hybrid', '114.1: event_mode accepts hybrid');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'attendance_sessions' AND column_name = 'join_url'
    ),
    'hybrid', '114.1: a session can carry its own join link');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'events' AND column_name = 'guidelines_summary'
    ),
    'hybrid', '114.2: events carry the guideline summary');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'event_registrations' AND column_name = 'team'
    ),
    'teams', '114.3: a registration carries its team');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'event_teams', 'SELECT')
      AND has_table_privilege('directus_app', 'event_teams', 'INSERT')
      AND has_table_privilege('directus_app', 'event_teams', 'UPDATE'),
    'teams', '114.3: the app can create and read teams');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_registrations', 'team', 'UPDATE'),
    'teams', '114.3: the app can assign a team');
END
$$;
