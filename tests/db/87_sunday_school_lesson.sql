-- Suite: Sunday School lesson number/title columns (migration 0295).
CREATE TABLE IF NOT EXISTS directus_fields (
  collection text NOT NULL,
  field text NOT NULL
);
\i services/directus/schema/migrations/20261229_0295_attendance_lesson.sql
\i services/directus/schema/migrations/20261229_0295_attendance_lesson.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'attendance_sessions'
        AND column_name IN ('lesson_number','lesson_title')) = 2,
    'batch124', '0295 adds lesson_number and lesson_title to attendance_sessions');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.attendance_sessions', 'lesson_number', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.attendance_sessions', 'lesson_title', 'INSERT'),
    'batch124', 'directus_app has lesson column grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM directus_fields
      WHERE collection = 'attendance_sessions'
        AND field IN ('lesson_number','lesson_title')) = 2,
    'batch124', 'directus_fields carries lesson metadata');
END $$;
\i services/directus/schema/migrations/rollback/20261229_0295_attendance_lesson.down.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'attendance_sessions'
        AND column_name IN ('lesson_number','lesson_title')) = 0,
    'batch124', '0295 rollback removes lesson columns');
END $$;
\i services/directus/schema/migrations/20261229_0295_attendance_lesson.sql

DROP TABLE IF EXISTS directus_fields;
