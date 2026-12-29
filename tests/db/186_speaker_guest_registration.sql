-- Suite 186: speaker guest/assistant registration constraints (0255).
\i services/directus/schema/migrations/20261222_0255_speaker_guest_registration.sql
\i services/directus/schema/migrations/20261222_0255_speaker_guest_registration.sql

DO $$
DECLARE
  v_event uuid;
  v_reg uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
  VALUES ('Suite 186 speaker guest probe', TIMESTAMPTZ '2026-12-22 09:00:00+00',
          TIMESTAMPTZ '2026-12-22 12:00:00+00')
  RETURNING id INTO v_event;

  INSERT INTO event_registrations
    (event, registrant_first_name, registrant_last_name, participant_category, source, extra_categories)
  VALUES (v_event, 'Guest', 'Assistant', 'guest', 'speaker_guest', ARRAY['guest'])
  RETURNING id INTO v_reg;

  PERFORM test_support.assert_true(
    (SELECT participant_category = 'guest' AND source = 'speaker_guest'
            AND extra_categories @> ARRAY['guest']
       FROM event_registrations WHERE id = v_reg),
    'speaker_guest', 'guest category and speaker_guest source write');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$UPDATE event_registrations SET participant_category = 'visitor' WHERE id = %L$q$, v_reg),
    '23514', 'speaker_guest', 'unknown participant category is rejected');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$UPDATE event_registrations SET extra_categories = ARRAY['visitor'] WHERE id = %L$q$, v_reg),
    '23514', 'speaker_guest', 'unknown extra category is rejected');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$UPDATE event_registrations SET source = 'teleporter' WHERE id = %L$q$, v_reg),
    '23514', 'speaker_guest', 'unknown registration source is rejected');

  DELETE FROM event_registrations WHERE id = v_reg;
  DELETE FROM events WHERE id = v_event;
END $$;
