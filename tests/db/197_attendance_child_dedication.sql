-- Suite 197: child dedication count on weekly attendance sheets (0266).

\i services/directus/schema/migrations/20261223_0266_attendance_child_dedication.sql
\i services/directus/schema/migrations/20261223_0266_attendance_child_dedication.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'attendance_sheets'
        AND column_name = 'child_dedication_count'
        AND data_type = 'integer'
        AND is_nullable = 'NO'
    ),
    'attendance_child_dedication', 'child_dedication_count column exists with default-safe integer type');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'attendance_sheets_child_dedication_count_check'
    ),
    'attendance_child_dedication', 'non-negative check constraint exists');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'attendance_sheets', 'child_dedication_count', 'SELECT')
    AND has_column_privilege('directus_app', 'attendance_sheets', 'child_dedication_count', 'INSERT')
    AND has_column_privilege('directus_app', 'attendance_sheets', 'child_dedication_count', 'UPDATE'),
    'attendance_child_dedication', 'directus_app can read and save the child dedication count');
END $$;

\i services/directus/schema/migrations/rollback/20261223_0266_attendance_child_dedication.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'attendance_sheets'
        AND column_name = 'child_dedication_count'
    ),
    'attendance_child_dedication', 'rollback removes child_dedication_count');
END $$;

\i services/directus/schema/migrations/20261223_0266_attendance_child_dedication.sql
