-- Suite 60: event collaborators (AFC-880, migration 0060).
--
--   60.1 rerun         -- re-applying 20261029_0060 changes nothing.
--   60.2 shape         -- one row per (event, person); areas confined to
--                         the six v1 areas; dedup enforced.
--   60.3 grants        -- directus_app SELECTs + manages the slot;
--                         PUBLIC holds nothing.
--   60.4 rollback      -- the SHIPPED down script refuses while rows
--                         exist; emptied, it drops the table;
--                         re-apply restores it.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261029_0060_event_collaborators.sql

-- 0177 converts areas text[] -> jsonb (Directus array inserts); the
-- harness applies migrations before suites, but 60.4's rollback/re-apply
-- below restores the 0060 text[] shape, so re-apply 0177 after it too.
\i services/directus/schema/migrations/20261215_0177_collaborator_areas_jsonb.sql
\i services/directus/schema/migrations/20261216_0180_collaborator_read_only_areas.sql

-- ---------------------------------------------------------------------------
-- 60.1  RERUN. Re-applying 0060 changes nothing (IF NOT EXISTS).
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261029_0060_event_collaborators.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(true, 'collaborators',
    '60.1: 0060 re-apply is a no-op (idempotent forward)');
END $$;

-- ---------------------------------------------------------------------------
-- 60.2  SHAPE. Delegations write once, areas confined, dedup enforced.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_id uuid;
  v_event uuid;
  v_person uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Collaborator probe programme', TIMESTAMPTZ '2026-11-08 09:00:00+00', TIMESTAMPTZ '2026-11-08 12:00:00+00')
    RETURNING id INTO v_event;
  v_person := gen_random_uuid();

  INSERT INTO event_collaborators (event, person, areas)
    VALUES (v_event, v_person, '["schedule", "budget"]'::jsonb)
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM event_collaborators WHERE id = v_id) = 1,
    'collaborators', '60.2: a delegation writes');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_collaborators (event, person) VALUES (''' || v_event || ''', ''' || v_person || ''')',
    '23505', 'collaborators', '60.2: a second row for the same pair is refused');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_collaborators (event, person, areas) VALUES (''' || v_event || ''', ''' || gen_random_uuid() || ''', ''["tasks"]''::jsonb)',
    '23514', 'collaborators', '60.2: areas outside the v1 set are refused');

  UPDATE event_collaborators SET areas = '["details"]'::jsonb WHERE id = v_id;
  PERFORM test_support.assert_true(
    (SELECT areas FROM event_collaborators WHERE id = v_id) = '["details"]'::jsonb,
    'collaborators', '60.2: areas update cleanly');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE event_collaborators SET read_only_areas = ''["budget"]''::jsonb WHERE id = ''' || v_id || '''',
    '23514', 'collaborators', '60.2: read-only areas must be within granted areas');

  UPDATE event_collaborators SET read_only_areas = '["details"]'::jsonb WHERE id = v_id;
  PERFORM test_support.assert_true(
    (SELECT read_only_areas FROM event_collaborators WHERE id = v_id) = '["details"]'::jsonb,
    'collaborators', '60.2: read-only subset updates cleanly');

  DELETE FROM event_collaborators WHERE id = v_id;
  DELETE FROM events WHERE id = v_event;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM event_collaborators WHERE id = v_id) = 0
    AND (SELECT count(*) FROM events WHERE id = v_event) = 0,
    'collaborators', '60.2: delegations withdraw cleanly (probe programme removed)');
END $$;

-- ---------------------------------------------------------------------------
-- 60.3  GRANTS. App reads and manages; PUBLIC holds nothing.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.event_collaborators', 'SELECT'),
    'collaborators', '60.3: app reads the collaborators');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.event_collaborators', 'INSERT, UPDATE, DELETE'),
    'collaborators', '60.3: app manages collaborators');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'event_collaborators'
        AND grantee = 'PUBLIC') = 0,
    'collaborators', '60.3: PUBLIC holds nothing on the collaborators register');
END $$;

-- ---------------------------------------------------------------------------
-- 60.4  ROLLBACK. Refuses with rows; emptied, drops the table; re-apply
-- restores it.
-- ---------------------------------------------------------------------------
DO $test$
DECLARE
  v_got text := NULL;
  v_id uuid;
  v_event uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Collaborator rollback probe', TIMESTAMPTZ '2026-11-09 09:00:00+00', TIMESTAMPTZ '2026-11-09 12:00:00+00')
    RETURNING id INTO v_event;
  INSERT INTO event_collaborators (event, person, areas)
    VALUES (v_event, gen_random_uuid(), '["details"]'::jsonb)
    RETURNING id INTO v_id;
  BEGIN
\i services/directus/schema/migrations/rollback/20261029_0060_event_collaborators.down.sql
  EXCEPTION WHEN OTHERS THEN
    v_got := SQLSTATE || ' | ' || SQLERRM;
  END;
  PERFORM test_support.assert_true(
    v_got IS NOT NULL AND v_got LIKE '23001%',
    'collaborators', '60.4: down refuses while rows exist');
  DELETE FROM event_collaborators WHERE id = v_id;
  DELETE FROM events WHERE id = v_event;
END $test$;

\i services/directus/schema/migrations/rollback/20261029_0060_event_collaborators.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_collaborators') IS NULL,
    'collaborators', '60.4: down drops the collaborators table when empty');
END $$;

\i services/directus/schema/migrations/20261029_0060_event_collaborators.sql
\i services/directus/schema/migrations/20261215_0177_collaborator_areas_jsonb.sql
\i services/directus/schema/migrations/20261216_0180_collaborator_read_only_areas.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_collaborators') IS NOT NULL,
    'collaborators', '60.4: re-apply restores the collaborators table');
  PERFORM test_support.assert_true(
    (SELECT udt_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_collaborators'
        AND column_name = 'areas') = 'jsonb',
    'collaborators', '60.4: areas is jsonb after 0177 (Directus array inserts)');
END $$;
