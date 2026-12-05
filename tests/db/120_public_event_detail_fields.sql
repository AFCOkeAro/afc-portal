-- Suite 120: public event detail fields grant (0125).
--
-- The portal's public event detail feed reads guidelines_url,
-- guidelines_summary, event_mode and meeting_link, but the two
-- portal-public events-read policies only allowlisted the original columns.
-- Directus refused the whole query (403 -> 503 cause 0059), breaking the
-- WordPress programme section even for published public events.
--
-- Suites run isolated: create the policy tables locally (same shape as
-- suite 103), so this file never depends on another suite's leftovers.

CREATE TABLE IF NOT EXISTS directus_policies (
  id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS directus_permissions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy      uuid,
  collection  text NOT NULL,
  action      text NOT NULL,
  fields      text NOT NULL DEFAULT '',
  permissions jsonb
);

-- Setup: the two real public policies with pre-0125 narrow rows, plus a
-- non-public decoy. Exact-match setup rows so a re-run never duplicates.
DO $$
DECLARE
  v_reader uuid;
  v_feed uuid;
  v_other uuid;
BEGIN
  SELECT id INTO v_reader FROM directus_policies WHERE name = 'afc-public-reader' LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO directus_policies (name) VALUES ('afc-public-reader') RETURNING id INTO v_reader;
  END IF;
  SELECT id INTO v_feed FROM directus_policies WHERE name = 'portal-public-feed' LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO directus_policies (name) VALUES ('portal-public-feed') RETURNING id INTO v_feed;
  END IF;
  SELECT id INTO v_other FROM directus_policies WHERE name = 'suite-120-staff' LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO directus_policies (name) VALUES ('suite-120-staff') RETURNING id INTO v_other;
  END IF;

  DELETE FROM directus_permissions
   WHERE collection = 'events' AND action = 'read'
     AND policy IN (v_reader, v_feed, v_other)
     AND fields IN ('id,title,summary,schedule',
                    'id,title,schedule_visibility,schedule',
                    'id,title');
  INSERT INTO directus_permissions (policy, collection, action, fields)
  VALUES
    (v_reader, 'events', 'read', 'id,title,summary,schedule'),
    (v_feed, 'events', 'read', 'id,title,schedule_visibility,schedule'),
    (v_other, 'events', 'read', 'id,title');
END $$;

-- Apply the migration under test onto the setup state.
\i services/directus/schema/migrations/20261205_0125_public_event_detail_fields.sql

DO $$
DECLARE
  v_reader uuid;
  v_feed uuid;
  v_other uuid;
BEGIN
  SELECT id INTO v_reader FROM directus_policies WHERE name = 'afc-public-reader' LIMIT 1;
  SELECT id INTO v_feed FROM directus_policies WHERE name = 'portal-public-feed' LIMIT 1;
  SELECT id INTO v_other FROM directus_policies WHERE name = 'suite-120-staff' LIMIT 1;

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM directus_permissions
       WHERE collection = 'events' AND action = 'read' AND policy = v_reader
         AND fields LIKE '%meeting_link%'
         AND fields LIKE '%guidelines_url%'
         AND fields LIKE '%guidelines_summary%'
         AND fields LIKE '%event_mode%'),
    'public-detail-fields', '120.1: afc-public-reader gains the four section fields');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM directus_permissions
       WHERE collection = 'events' AND action = 'read' AND policy = v_feed
         AND fields LIKE '%meeting_link%'
         AND fields LIKE '%guidelines_url%'
         AND fields LIKE '%guidelines_summary%'
         AND fields LIKE '%event_mode%'),
    'public-detail-fields', '120.2: portal-public-feed gains the four section fields');
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions
      WHERE collection = 'events' AND action = 'read' AND policy = v_other)
    = 'id,title',
    'public-detail-fields', '120.3: non-public policies are untouched');
END $$;

-- Idempotent re-apply at top level.
\i services/directus/schema/migrations/20261205_0125_public_event_detail_fields.sql

DO $$
DECLARE
  v_reader uuid;
BEGIN
  SELECT id INTO v_reader FROM directus_policies WHERE name = 'afc-public-reader' LIMIT 1;
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM directus_permissions
       WHERE collection = 'events' AND action = 'read' AND policy = v_reader
         AND fields LIKE '%meeting_link%%meeting_link%'),
    'public-detail-fields', '120.4: re-apply does not duplicate fields');
END $$;
