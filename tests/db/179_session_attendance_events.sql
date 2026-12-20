-- Suite 179: attendance session event log (0235).
\i services/directus/schema/migrations/20261220_0235_session_attendance_events.sql
\i services/directus/schema/migrations/20261220_0235_session_attendance_events.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.attendance_session_events') IS NOT NULL,
    'session_attendance_events', 'attendance_session_events exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.attendance_session_events', 'SELECT, INSERT'),
    'session_attendance_events', 'directus_app can select and insert events');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.attendance_session_events'::regclass
        AND conname = 'attendance_session_events_action_check'
        AND pg_get_constraintdef(oid) LIKE '%check_in_after_checkout%'),
    'session_attendance_events', 'action check includes post-checkout re-scan');
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO attendance_session_events (session, event, action)
       VALUES (gen_random_uuid(), gen_random_uuid(), 'bogus')$q$,
    '23514', 'session_attendance_events', 'unknown action is rejected');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'attendance_session_events'
        AND grantee = 'PUBLIC') = 0,
    'session_attendance_events', 'PUBLIC holds nothing on the event trail');
END $$;
