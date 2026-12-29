-- Suite 181: badge scanner scan trail (0240).
\i services/directus/schema/migrations/20261221_0240_event_scan_events.sql
\i services/directus/schema/migrations/20261221_0240_event_scan_events.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_scan_events') IS NOT NULL,
    'event_scan_events', 'event_scan_events exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.event_scan_events', 'SELECT, INSERT'),
    'event_scan_events', 'directus_app can select and insert scan events');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_scan_events'::regclass
        AND conname = 'event_scan_events_result_check'
        AND pg_get_constraintdef(oid) LIKE '%already_checked_in%'),
    'event_scan_events', 'result check includes already_checked_in');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_scan_events'::regclass
        AND conname = 'event_scan_events_source_check'
        AND pg_get_constraintdef(oid) LIKE '%telegram%'),
    'event_scan_events', 'source check includes telegram');
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO event_scan_events (event, result)
       VALUES (gen_random_uuid(), 'bogus')$q$,
    '23514', 'event_scan_events', 'unknown scan result is rejected');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'event_scan_events'
        AND grantee = 'PUBLIC') = 0,
    'event_scan_events', 'PUBLIC holds nothing on the scan trail');
END $$;
