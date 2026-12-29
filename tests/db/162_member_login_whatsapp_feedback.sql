-- Suite 162: member login policy field + WhatsApp event feedback (0217).
\i services/directus/schema/migrations/20261218_0217_member_login_whatsapp_feedback.sql
\i services/directus/schema/migrations/20261218_0217_member_login_whatsapp_feedback.sql

DO $$
DECLARE
  v_event uuid;
  v_id uuid;
  v_feedback_cols text;
  v_event_cols text;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'events'
         AND column_name = 'feedback_whatsapp_mode'
         AND data_type = 'boolean' AND is_nullable = 'NO' AND column_default = 'false'
    ),
    'whatsapp_feedback', 'events.feedback_whatsapp_mode defaults to false');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.events', 'feedback_whatsapp_mode', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.events', 'feedback_whatsapp_mode', 'SELECT'),
    'whatsapp_feedback', 'directus_app can read/update the WhatsApp feedback switch');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'event_feedback'
         AND column_name = 'source' AND is_nullable = 'NO' AND column_default = '''form''::text'
    ),
    'whatsapp_feedback', 'event_feedback.source defaults to form');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.event_feedback', 'source', 'INSERT'),
    'whatsapp_feedback', 'directus_app can insert event_feedback.source');

  INSERT INTO events (title, start_at, end_at)
    VALUES ('WhatsApp feedback probe', TIMESTAMPTZ '2026-12-18 09:00:00+00', TIMESTAMPTZ '2026-12-18 12:00:00+00')
    RETURNING id INTO v_event;
  PERFORM test_support.assert_true(
    (SELECT feedback_whatsapp_mode FROM events WHERE id = v_event) = false,
    'whatsapp_feedback', 'new events default to form/link feedback');
  UPDATE events SET feedback_whatsapp_mode = true WHERE id = v_event;

  INSERT INTO event_feedback (event, name, message, source)
    VALUES (v_event, 'Reply Probe', 'Great event', 'whatsapp')
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT source FROM event_feedback WHERE id = v_id) = 'whatsapp',
    'whatsapp_feedback', 'WhatsApp replies are stored with source=whatsapp');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_feedback (event, message, source) VALUES (''' || v_event || ''', ''x'', ''sms'')',
    '23514', 'whatsapp_feedback', 'unknown feedback source is refused');
  DELETE FROM event_feedback WHERE id = v_id;
  DELETE FROM events WHERE id = v_event;
END $$;

-- Policy field append proof on minimal Directus-shaped tables.
CREATE TABLE IF NOT EXISTS directus_roles (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, name text);
CREATE TABLE IF NOT EXISTS directus_policies (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, name text);
CREATE TABLE IF NOT EXISTS directus_access (id serial PRIMARY KEY, role uuid, policy uuid);
CREATE TABLE IF NOT EXISTS directus_permissions (
  id serial PRIMARY KEY, collection text, action text, fields text, policy uuid
);
DO $$
DECLARE
  v_role uuid;
  v_policy uuid;
BEGIN
  INSERT INTO directus_roles (name) VALUES ('No Access') RETURNING id INTO v_role;
  INSERT INTO directus_policies (name) VALUES ('Test 162 No Access Policy') RETURNING id INTO v_policy;
  INSERT INTO directus_access (role, policy) VALUES (v_role, v_policy);
  INSERT INTO directus_permissions (collection, action, fields, policy)
    VALUES ('directus_users', 'read', 'id,email,person', v_policy);
  INSERT INTO directus_permissions (collection, action, fields, policy)
    VALUES ('events', 'read', 'id,title', v_policy);
  INSERT INTO directus_permissions (collection, action, fields, policy)
    VALUES ('event_feedback', 'create', 'event,name', v_policy);
END $$;
\i services/directus/schema/migrations/20261218_0217_member_login_whatsapp_feedback.sql
DO $$
DECLARE
  v_policy uuid;
BEGIN
  SELECT id INTO v_policy FROM directus_policies WHERE name = 'Test 162 No Access Policy' LIMIT 1;
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions WHERE policy = v_policy AND collection='directus_users' AND action='read') = 'id,email,person,member_person',
    'whatsapp_feedback', 'No Access directus_users read gains member_person');
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions WHERE policy = v_policy AND collection='events' AND action='read') LIKE '%feedback_whatsapp_mode%',
    'whatsapp_feedback', 'event read policy gains feedback_whatsapp_mode');
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions WHERE policy = v_policy AND collection='event_feedback' AND action='create') LIKE '%source%',
    'whatsapp_feedback', 'event feedback create policy gains source');
  DELETE FROM directus_permissions WHERE policy = v_policy;
  DELETE FROM directus_access WHERE policy = v_policy;
  DELETE FROM directus_policies WHERE id = v_policy;
  DELETE FROM directus_roles WHERE name = 'No Access';
END $$;
