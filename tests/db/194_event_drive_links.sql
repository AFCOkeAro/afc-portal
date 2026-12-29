-- Suite 194: event Event Drive folders + collaborator drive area (0263).
-- Verifies schema, event FK/unique, collaborator area constraint and grants.

\i services/directus/schema/migrations/20261223_0263_event_drive_links.sql
\i services/directus/schema/migrations/20261223_0263_event_drive_links.sql

DO $$
DECLARE
  v_event uuid;
  v_link uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Event Drive Probe', now(), now())
    RETURNING id INTO v_event;

  INSERT INTO event_drive_links (event, label, folder_id, description)
    VALUES (v_event, 'Planning folder', 'abcDEF123456', 'Internal planning files')
    RETURNING id INTO v_link;

  PERFORM test_support.assert_true(
    to_regclass('public.event_drive_links') IS NOT NULL,
    'event_drive_links', 'event_drive_links table exists');

  PERFORM test_support.assert_true(
    (SELECT event FROM event_drive_links WHERE id = v_link) = v_event,
    'event_drive_links', 'a planning folder is linked to its event');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_drive_links (event, label, folder_id) VALUES (''' ||
      v_event || ''', ''Duplicate'', ''abcDEF123456'')',
    '23505', 'event_drive_links', 'the same folder cannot be linked twice on one event');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'event_drive_links', 'SELECT')
    AND has_table_privilege('directus_app', 'event_drive_links', 'INSERT')
    AND has_table_privilege('directus_app', 'event_drive_links', 'UPDATE')
    AND has_table_privilege('directus_app', 'event_drive_links', 'DELETE'),
    'event_drive_links', 'directus_app can manage event drive links');

  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'event_collaborators_areas')
    ) LIKE '%drive%',
    'event_drive_links', 'event collaborator area check accepts drive');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_collaborators (event, person, areas) VALUES (''' ||
      v_event || ''', ''00000000-0000-0000-0000-000000000194'', ''["unknown_area"]''::jsonb)',
    '23514', 'event_drive_links', 'unknown collaborator areas are refused');

  DELETE FROM event_drive_links WHERE id = v_link;
  DELETE FROM events WHERE id = v_event;
END $$;

\i services/directus/schema/migrations/rollback/20261223_0263_event_drive_links.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_drive_links') IS NULL,
    'event_drive_links', 'rollback removes the event drive links table');
  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'event_collaborators_areas')
    ) NOT LIKE '%drive%',
    'event_drive_links', 'rollback restores the previous collaborator area check');
END $$;

\i services/directus/schema/migrations/20261223_0263_event_drive_links.sql
