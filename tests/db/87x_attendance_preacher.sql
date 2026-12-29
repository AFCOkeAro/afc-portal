-- Suite: preacher name and sermon topic columns (migration 0293).
DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'attendance_sessions'
        AND column_name IN ('preacher_name','sermon_topic')) = 2,
    'batch122', '0293 adds preacher_name and sermon_topic to attendance_sessions');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.attendance_sessions', 'preacher_name', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.attendance_sessions', 'sermon_topic', 'INSERT'),
    'batch122', 'directus_app has preacher/topic column grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM directus_fields
      WHERE collection = 'attendance_sessions'
        AND field IN ('preacher_name','sermon_topic')) = 2,
    'batch122', 'directus_fields carries preacher/topic metadata');
END $$;
