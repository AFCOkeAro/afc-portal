-- Suite 187: event announcements, Telegram feedback source and announcements
-- collaborator area (0256).
\i services/directus/schema/migrations/20261222_0256_event_announcements.sql
\i services/directus/schema/migrations/20261222_0256_event_announcements.sql

DO $$
DECLARE
  v_event uuid;
  v_announcement uuid;
  v_feedback uuid;
  v_collab uuid;
  v_person uuid := '18700000-0000-4000-8000-000000000001';
BEGIN
  INSERT INTO events (title, start_at, end_at)
  VALUES ('Suite 187 announcements probe', TIMESTAMPTZ '2026-12-22 09:00:00+00',
          TIMESTAMPTZ '2026-12-22 12:00:00+00')
  RETURNING id INTO v_event;

  INSERT INTO event_announcements (event, title, body, category, pinned)
  VALUES (v_event, 'Next session', 'Next session is starting now.', 'session', true)
  RETURNING id INTO v_announcement;

  PERFORM test_support.assert_true(
    (SELECT category = 'session' AND pinned AND is_active
       FROM event_announcements WHERE id = v_announcement),
    'event_announcements', 'valid announcement writes with defaults');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$INSERT INTO event_announcements (event, body, category)
              VALUES (%L, 'Bad category', 'teleporter')$q$, v_event),
    '23514', 'event_announcements', 'unknown announcement category is rejected');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$INSERT INTO event_announcements (event, body)
              VALUES (%L, '   ')$q$, v_event),
    '23514', 'event_announcements', 'blank announcement body is rejected');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$INSERT INTO event_announcements (event, title, body)
              VALUES (%L, repeat('x', 161), 'Too long title')$q$, v_event),
    '23514', 'event_announcements', 'overlong announcement title is rejected');

  INSERT INTO event_feedback (event, name, source)
  VALUES (v_event, 'Telegram Attendee', 'telegram')
  RETURNING id INTO v_feedback;
  PERFORM test_support.assert_equals(
    (SELECT source FROM event_feedback WHERE id = v_feedback),
    'telegram', 'event_feedback', 'telegram feedback source is accepted');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$INSERT INTO event_feedback (event, name, source)
              VALUES (%L, 'Bad Source', 'pigeon')$q$, v_event),
    '23514', 'event_feedback', 'unknown feedback source is rejected');

  INSERT INTO event_collaborators (event, person, areas)
  VALUES (v_event, v_person, '["registration", "announcements"]'::jsonb)
  RETURNING id INTO v_collab;
  PERFORM test_support.assert_true(
    (SELECT areas @> '["announcements"]'::jsonb FROM event_collaborators WHERE id = v_collab),
    'event_collaborators', 'announcements collaborator area is accepted');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$INSERT INTO event_collaborators (event, person, areas)
              VALUES (%L, gen_random_uuid(), '["unknown"]'::jsonb)$q$, v_event),
    '23514', 'event_collaborators', 'unknown collaborator area is rejected');

  DELETE FROM event_collaborators WHERE id = v_collab;
  DELETE FROM event_feedback WHERE id = v_feedback;
  DELETE FROM event_announcements WHERE id = v_announcement;
  DELETE FROM events WHERE id = v_event;
END $$;
