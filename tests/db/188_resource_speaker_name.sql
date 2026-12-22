-- Suite 188: event resource speaker name override (0257).
\i services/directus/schema/migrations/20261222_0257_resource_speaker_name.sql
\i services/directus/schema/migrations/20261222_0257_resource_speaker_name.sql

DO $$
DECLARE
  v_event uuid;
  v_resource uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
  VALUES ('Suite 188 resource speaker probe', TIMESTAMPTZ '2026-12-22 09:00:00+00',
          TIMESTAMPTZ '2026-12-22 12:00:00+00')
  RETURNING id INTO v_event;

  INSERT INTO event_resources
    (event, title, source_type, kind, url, status, speaker_name_override)
  VALUES (v_event, 'Speaker override probe', 'link', 'document',
          'https://example.com/probe', 'approved', 'Pastor Ada Okafor')
  RETURNING id INTO v_resource;

  PERFORM test_support.assert_true(
    (SELECT speaker_name_override = 'Pastor Ada Okafor'
       FROM event_resources WHERE id = v_resource),
    'resource_speaker_name', 'speaker name override stores on a resource');

  PERFORM test_support.assert_not_raises(
    NULL,
    format($q$UPDATE event_resources SET speaker_name_override = NULL WHERE id = %L$q$, v_resource),
    'resource_speaker_name', 'blank/null override clears back to the linked speaker name');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$UPDATE event_resources SET speaker_name_override = '   ' WHERE id = %L$q$, v_resource),
    '23514', 'resource_speaker_name', 'blank override text is rejected');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$UPDATE event_resources SET speaker_name_override = repeat('x', 201) WHERE id = %L$q$, v_resource),
    '23514', 'resource_speaker_name', 'overlong speaker name override is rejected');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_resources', 'speaker_name_override', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_resources', 'speaker_name_override', 'INSERT'),
    'resource_speaker_name', 'directus_app can insert/update speaker_name_override');

  DELETE FROM event_resources WHERE id = v_resource;
  DELETE FROM events WHERE id = v_event;
END $$;
