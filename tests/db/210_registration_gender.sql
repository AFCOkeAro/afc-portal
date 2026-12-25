-- Suite 210: mandatory registration gender column (0290).

\i services/directus/schema/migrations/20261225_0290_registration_gender.sql
\i services/directus/schema/migrations/20261225_0290_registration_gender.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_registrations'
        AND column_name = 'gender'
        AND data_type = 'text'
    ),
    'registration_gender', 'event_registrations.gender column exists');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'event_registrations_gender_check'
    ),
    'registration_gender', 'male/female check constraint exists');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_registrations', 'gender', 'SELECT')
    AND has_column_privilege('directus_app', 'event_registrations', 'gender', 'INSERT')
    AND has_column_privilege('directus_app', 'event_registrations', 'gender', 'UPDATE'),
    'registration_gender', 'directus_app can read and save registration gender');
END $$;

\i services/directus/schema/migrations/rollback/20261225_0290_registration_gender.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_registrations'
        AND column_name = 'gender'
    ),
    'registration_gender', 'rollback removes registration gender');
END $$;

\i services/directus/schema/migrations/20261225_0290_registration_gender.sql
