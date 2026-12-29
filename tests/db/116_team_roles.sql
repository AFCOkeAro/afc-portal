-- Suite 116: person edit grants and team roles (0117).
\i services/directus/schema/migrations/20261204_0117_person_edit_team_roles.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'people', 'marriage_date', 'UPDATE')
      AND has_column_privilege('directus_app', 'people', 'locality', 'UPDATE')
      AND has_column_privilege('directus_app', 'people', 'sub_location', 'UPDATE'),
    'people-edit', '116.1: the app may update the staff form columns');
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'people' AND column_name = 'preferred_name'
    ) OR has_column_privilege('directus_app', 'people', 'preferred_name', 'UPDATE'),
    'people-edit', '116.1: preferred_name is writable when the base shape carries it');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_registrations', 'team_role', 'UPDATE'),
    'teams', '116.2: the app may assign a team role');
END
$$;
