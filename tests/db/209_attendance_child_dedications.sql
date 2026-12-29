-- Suite 209: structured child dedications + Christmas Program taxonomy (0289).

\i services/directus/schema/migrations/20261225_0289_attendance_child_dedications.sql
\i services/directus/schema/migrations/20261225_0289_attendance_child_dedications.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'attendance_sheets'
        AND column_name = 'child_dedications'
        AND data_type = 'jsonb'
        AND is_nullable = 'NO'
    ),
    'attendance_child_dedications', 'child_dedications jsonb column exists');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'attendance_sheets_child_dedications_check'
    ),
    'attendance_child_dedications', 'json array check constraint exists');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'attendance_sheets', 'child_dedications', 'SELECT')
    AND has_column_privilege('directus_app', 'attendance_sheets', 'child_dedications', 'INSERT')
    AND has_column_privilege('directus_app', 'attendance_sheets', 'child_dedications', 'UPDATE'),
    'attendance_child_dedications', 'directus_app can read and save structured dedications');

  PERFORM test_support.assert_true(
    (SELECT pg_get_constraintdef(oid) LIKE '%christmas_program%'
     FROM pg_constraint WHERE conname = 'attendance_sheets_special_program_check'),
    'attendance_child_dedications', 'special programme taxonomy includes Christmas Program');
END $$;

\i services/directus/schema/migrations/rollback/20261225_0289_attendance_child_dedications.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'attendance_sheets'
        AND column_name = 'child_dedications'
    ),
    'attendance_child_dedications', 'rollback removes child_dedications');
END $$;

\i services/directus/schema/migrations/20261225_0289_attendance_child_dedications.sql
