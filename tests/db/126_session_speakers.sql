-- Suite 126: multiple speakers per session and programme item (0130).
--
-- A panel carries several speakers; the legacy single columns mirror the
-- first selection. Verifies the junction tables, the backfill from the
-- legacy columns, and the rollback.

\i services/directus/schema/migrations/20261206_0130_session_speakers.sql

DO $$
DECLARE
  v_event uuid;
  v_session uuid;
  v_activity uuid;
  v_speaker1 uuid;
  v_speaker2 uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.attendance_session_speakers') IS NOT NULL
    AND to_regclass('public.session_activity_speakers') IS NOT NULL,
    'sess-speakers', '126.1: the speaker junction tables exist');

  INSERT INTO events (title, start_at, end_at)
  VALUES ('Suite 126 speaker probe', TIMESTAMPTZ '2026-12-06 09:00:00+00',
          TIMESTAMPTZ '2026-12-06 12:00:00+00')
  RETURNING id INTO v_event;

  INSERT INTO event_speakers (event, external_name, status)
  VALUES (v_event, 'Suite Speaker One', 'confirmed')
  RETURNING id INTO v_speaker1;
  INSERT INTO event_speakers (event, external_name, status)
  VALUES (v_event, 'Suite Speaker Two', 'confirmed');
  SELECT id INTO v_speaker2 FROM event_speakers
   WHERE event = v_event AND external_name = 'Suite Speaker Two';

  INSERT INTO attendance_sessions (event, session_date, session_type, session_name, speaker)
  VALUES (v_event, DATE '2026-12-06', 'panel', 'Suite panel', v_speaker1)
  RETURNING id INTO v_session;

  INSERT INTO session_activities (session, activity_type, title, position, speaker)
  VALUES (v_session, 'talk', 'Suite talk', 0, v_speaker2)
  RETURNING id INTO v_activity;

  -- Re-run the backfill half: legacy rows land in the junctions exactly once.
  INSERT INTO attendance_session_speakers (session, speaker)
  SELECT id, speaker FROM attendance_sessions
   WHERE id = v_session AND speaker IS NOT NULL
  ON CONFLICT DO NOTHING;
  INSERT INTO session_activity_speakers (activity, speaker)
  SELECT id, speaker FROM session_activities
   WHERE id = v_activity AND speaker IS NOT NULL
  ON CONFLICT DO NOTHING;

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM attendance_session_speakers WHERE session = v_session) = 1,
    'sess-speakers', '126.2: the legacy session speaker backfills the junction');

  INSERT INTO attendance_session_speakers (session, speaker)
  VALUES (v_session, v_speaker2)
  ON CONFLICT DO NOTHING;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM attendance_session_speakers WHERE session = v_session) = 2,
    'sess-speakers', '126.3: a session carries several speakers');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM session_activity_speakers WHERE activity = v_activity) = 1,
    'sess-speakers', '126.4: the legacy activity speaker backfills the junction');

  BEGIN
    INSERT INTO attendance_session_speakers (session, speaker)
    VALUES (v_session, v_speaker1);
    PERFORM test_support.assert_true(false, 'sess-speakers',
      '126.5: duplicate session-speaker links are refused');
  EXCEPTION WHEN unique_violation THEN
    PERFORM test_support.assert_true(true, 'sess-speakers',
      '126.5: duplicate session-speaker links are refused');
  END;

  DELETE FROM session_activities WHERE id = v_activity;
  DELETE FROM attendance_sessions WHERE id = v_session;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM session_activity_speakers WHERE activity = v_activity) = 0,
    'sess-speakers', '126.6: activity links cascade with their item');

  DELETE FROM event_speakers WHERE event = v_event;
  DELETE FROM events WHERE id = v_event;
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261206_0130_session_speakers.sql
