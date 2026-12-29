-- Suite 192: public event feed check-in window fields (0261).
-- Reproduces the public policy allowlist that broke the public event detail
-- route and schedule, applies the migration twice, and verifies idempotence.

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
  SELECT id INTO v_other FROM directus_policies WHERE name = 'suite-192-staff' LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO directus_policies (name) VALUES ('suite-192-staff') RETURNING id INTO v_other;
  END IF;

  DELETE FROM directus_permissions
   WHERE collection = 'events' AND action = 'read'
     AND policy IN (v_reader, v_feed, v_other);
  INSERT INTO directus_permissions (policy, collection, action, fields)
  VALUES
    (v_reader, 'events', 'read', 'id,title,schedule'),
    (v_feed, 'events', 'read', 'id,title'),
    (v_other, 'events', 'read', 'id,title');
END $$;

\i services/directus/schema/migrations/20261223_0261_public_event_schedule_fields.sql
\i services/directus/schema/migrations/20261223_0261_public_event_schedule_fields.sql

DO $$
DECLARE
  v_reader uuid;
  v_feed uuid;
  v_other uuid;
BEGIN
  SELECT id INTO v_reader FROM directus_policies WHERE name = 'afc-public-reader' LIMIT 1;
  SELECT id INTO v_feed FROM directus_policies WHERE name = 'portal-public-feed' LIMIT 1;
  SELECT id INTO v_other FROM directus_policies WHERE name = 'suite-192-staff' LIMIT 1;

  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions
      WHERE collection = 'events' AND action = 'read' AND policy = v_reader)
      = 'id,title,schedule,session_checkin_cutoff_minutes_after_start,session_list_hide_minutes_after_end',
    'public_schedule_fields', 'afc-public-reader gains both check-in window fields');

  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions
      WHERE collection = 'events' AND action = 'read' AND policy = v_feed)
      = 'id,title,session_checkin_cutoff_minutes_after_start,session_list_hide_minutes_after_end',
    'public_schedule_fields', 'portal-public-feed gains both check-in window fields');

  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions
      WHERE collection = 'events' AND action = 'read' AND policy = v_other)
      = 'id,title',
    'public_schedule_fields', 'non-public policies are untouched');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM directus_permissions
      WHERE collection = 'events' AND action = 'read' AND policy IN (v_reader, v_feed)
        AND fields LIKE '%session_checkin_cutoff_minutes_after_start%session_checkin_cutoff_minutes_after_start%') = 0,
    'public_schedule_fields', 're-apply does not duplicate fields');
END $$;
