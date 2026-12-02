-- Suite 101: Phase 2 follow-ups — device pairing, budget defaults/sub-sessions,
-- resource visibility, session summaries.
--
-- The forward migrations are applied by the harness before the suites; this
-- suite re-applies them where it needs their idempotent side effects and pins
-- the new constraints/grants.

\i services/directus/schema/migrations/20261203_0098_accommodation.sql
\i services/directus/schema/migrations/20261203_0097_device_pairing.sql
\i services/directus/schema/migrations/20261203_0107_event_residential_grant.sql
\i services/directus/schema/migrations/20261203_0098_budget_defaults_and_sub_sessions.sql
\i services/directus/schema/migrations/20261203_0099_resource_visibility.sql
\i services/directus/schema/migrations/20261203_0100_recurring_events.sql
\i services/directus/schema/migrations/20261203_0101_whatsapp_ticket_template_v4.sql
\i services/directus/schema/migrations/20261203_0103_resource_roles_jsonb.sql
\i services/directus/schema/migrations/20261203_0104_event_resource_session_insert.sql
\i services/directus/schema/migrations/20261203_0105_public_resource_fields.sql

-- ---------------------------------------------------------------------------
-- 101.1  DEVICE PAIRING. A pending kiosk has no credential; an active one
--        must, while a station never does.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_event uuid;
  v_device uuid;
  v_got text;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Pairing probe', TIMESTAMPTZ '2026-12-03 09:00:00+00',
            TIMESTAMPTZ '2026-12-03 12:00:00+00')
    RETURNING id INTO v_event;

  INSERT INTO event_devices (event, label, kind, scope, status,
                             pairing_code_hash, pairing_expires_at)
    VALUES (v_event, 'Pending kiosk', 'kiosk', 'event', 'pending',
            'pair-hash-101', now() + interval '15 minutes')
    RETURNING id INTO v_device;
  PERFORM test_support.assert_true(
    (SELECT credential_hash FROM event_devices WHERE id = v_device) IS NULL,
    'devices-pair', '101.1: a pending kiosk holds no credential');

  BEGIN
    INSERT INTO event_devices (event, label, kind, scope, status)
      VALUES (v_event, 'Active without credential', 'kiosk', 'event', 'active');
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'devices-pair',
    '101.1: an active kiosk cannot exist without a credential');

  INSERT INTO event_devices (event, label, kind, scope, status)
    VALUES (v_event, 'Active station', 'station', 'event', 'active');
  PERFORM test_support.assert_true(
    (SELECT status FROM event_devices WHERE label = 'Active station') = 'active',
    'devices-pair', '101.1: a station is active without a credential');

  BEGIN
    INSERT INTO event_devices (event, label, kind, scope, status,
                               pairing_code_hash)
      VALUES (v_event, 'Duplicate pair code', 'kiosk', 'event', 'pending',
              'pair-hash-101');
    v_got := NULL;
  EXCEPTION WHEN unique_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23505', 'devices-pair',
    '101.1: a pairing code hash is unique');

  DELETE FROM event_devices WHERE event = v_event;
  DELETE FROM events WHERE id = v_event;
END $$;

-- ---------------------------------------------------------------------------
-- 101.2  BUDGETS + SUB-SESSIONS + SUMMARY.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_event uuid;
  v_session uuid;
  v_count integer;
  v_got text;
BEGIN
  PERFORM test_support.assert_equals(
    (SELECT label FROM expense_categories WHERE key = 'transport'),
    'Transportation', 'budgets', '101.2: transport is labelled Transportation');
  PERFORM test_support.assert_equals(
    (SELECT label FROM expense_categories WHERE key = 'honorarium'),
    'Honorarium and Gift', 'budgets',
    '101.2: honorarium is labelled Honorarium and Gift');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM expense_categories WHERE key = 'resources')
    AND EXISTS (SELECT 1 FROM expense_categories WHERE key = 'admin_secretariat'),
    'budgets', '101.2: Resources and Admin and Secretariat exist');

  INSERT INTO events (title, start_at, end_at)
    VALUES ('Budget default probe', TIMESTAMPTZ '2026-12-04 09:00:00+00',
            TIMESTAMPTZ '2026-12-04 12:00:00+00')
    RETURNING id INTO v_event;
  \i services/directus/schema/migrations/20261203_0098_budget_defaults_and_sub_sessions.sql
  SELECT count(*) INTO v_count FROM event_budgets WHERE event = v_event
   AND category_key IN ('feeding', 'publicity', 'transport');
  PERFORM test_support.assert_true(v_count = 3, 'budgets',
    '101.2: a current event gets the three default budget lines');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'attendance_sessions'
               AND column_name = 'summary'), 'attendance',
    '101.2: attendance_sessions carries a summary');

  INSERT INTO attendance_sessions (event, session_date, session_type,
                                   session_name, summary)
    VALUES (v_event, DATE '2026-12-04', 'keynote', 'Keynote probe',
            'A short summary.')
    RETURNING id INTO v_session;
  PERFORM test_support.assert_true(
    (SELECT summary FROM attendance_sessions WHERE session_name = 'Keynote probe') =
    'A short summary.', 'attendance', '101.2: a summary writes');

  BEGIN
    INSERT INTO attendance_sessions (event, session_date, session_type,
                                     session_name)
      VALUES (v_event, DATE '2026-12-04', 'not_a_type', 'Bad type probe');
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'attendance',
    '101.2: an unknown session type is refused');

  DELETE FROM event_budgets WHERE event = v_event;
  DELETE FROM attendance_sessions WHERE id = v_session;
  DELETE FROM events WHERE id = v_event;
END $$;

-- ---------------------------------------------------------------------------
-- 101.3  RESOURCE VISIBILITY. Role-limited rows need roles; other classes
--        must not carry roles.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_event uuid;
  v_got text;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Visibility probe', TIMESTAMPTZ '2026-12-05 09:00:00+00',
            TIMESTAMPTZ '2026-12-05 12:00:00+00')
    RETURNING id INTO v_event;

  INSERT INTO event_resources (event, title, source_type, kind, url,
                               status, visibility, allowed_roles)
    VALUES (v_event, 'Public link', 'link', 'document', 'https://example.test',
            'approved', 'public', '[]'::jsonb);

  BEGIN
    INSERT INTO event_resources (event, title, source_type, kind, url,
                                 status, visibility, allowed_roles)
      VALUES (v_event, 'Bad roles', 'link', 'document', 'https://example.test',
              'approved', 'public', '["branch_admin"]'::jsonb);
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'resources',
    '101.3: a non-role resource cannot carry roles');

  INSERT INTO event_resources (event, title, source_type, kind, url,
                               status, visibility, allowed_roles)
    VALUES (v_event, 'Role-limited', 'link', 'document', 'https://example.test',
            'approved', 'roles', '["branch_admin"]'::jsonb);

  BEGIN
    INSERT INTO event_resources (event, title, source_type, kind, url,
                                 status, visibility, allowed_roles)
      VALUES (v_event, 'Role-limited without roles', 'link', 'document',
              'https://example.test', 'approved', 'roles', '[]'::jsonb);
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'resources',
    '101.3: a role-limited resource needs at least one role');

  DELETE FROM event_resources WHERE event = v_event;
  DELETE FROM events WHERE id = v_event;
END $$;

-- ---------------------------------------------------------------------------
-- 101.4  RECURRING SERIES + WHATSAPP V4 DEFINITION.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_parent uuid;
  v_child uuid;
  v_got text;
BEGIN
  INSERT INTO events (title, start_at, end_at, is_series, recurrence,
                      recurrence_until, registration_mode, registration_open,
                      feedback_enabled)
    VALUES ('Series probe', TIMESTAMPTZ '2026-12-06 09:00:00+00',
            TIMESTAMPTZ '2026-12-06 11:00:00+00', true, 'weekly',
            DATE '2026-12-27', 'none', false, true)
    RETURNING id INTO v_parent;

  INSERT INTO events (title, start_at, end_at, series_id, is_series,
                      registration_mode, registration_open, feedback_enabled)
    VALUES ('Series probe occurrence', TIMESTAMPTZ '2026-12-06 09:00:00+00',
            TIMESTAMPTZ '2026-12-06 11:00:00+00', v_parent, false, 'none',
            false, true)
    RETURNING id INTO v_child;
  PERFORM test_support.assert_true(
    (SELECT series_id FROM events WHERE id = v_child) = v_parent,
    'events-recurring', '101.4: an occurrence links to its series parent');

  BEGIN
    INSERT INTO events (title, start_at, end_at, registration_mode,
                        registration_open)
      VALUES ('Bad no-registration probe', now(), now(), 'none', true);
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'events-recurring',
    '101.4: no-registration events cannot stay open for registration');

  BEGIN
    INSERT INTO events (title, start_at, end_at, recurrence)
      VALUES ('Bad recurrence probe', now(), now(), 'weekly');
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'events-recurring',
    '101.4: a recurrence needs an end date');

  DELETE FROM events WHERE id = v_child;
  DELETE FROM events WHERE id = v_parent;

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM message_templates
             WHERE key = 'ticket_confirmation_wa_v4'
               AND approval_status = 'pending_provider'
               AND jsonb_array_length(buttons) = 3),
    'whatsapp-templates',
    '101.4: the v4 ticket template is defined with three buttons, pending provider approval');
END $$;

-- ---------------------------------------------------------------------------
-- 101.5  GRANTS.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.attendance_sessions',
                         'summary', 'UPDATE'), 'attendance',
    '101.4: app may write a session summary');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.event_resources',
                         'visibility', 'UPDATE'), 'resources',
    '101.4: app may change resource visibility');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.event_devices',
                         'pairing_code_hash', 'UPDATE'), 'devices-pair',
    '101.4: app may write the pairing hash');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.event_resources',
                         'session_id', 'INSERT'), 'resources',
    '101.4: app may insert a session-linked resource');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.events',
                         'is_residential', 'INSERT'), 'events',
    '101.4: app may insert the residential event flag');
END $$;
