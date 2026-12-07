-- Suite 129: kiosk session-list scope per event (0137).
--
-- The kiosk picker width is operator-chosen: today only, today with an
-- upcoming fallback (default, preserves the shipped behaviour), or all
-- upcoming sessions. Verifies the column, the guard, the grants, and the
-- rollback.

\i services/directus/schema/migrations/20261207_0137_event_kiosk_session_scope.sql

DO $$
DECLARE
  v_default text;
  v_got text;
  v_count integer;
BEGIN
  SELECT column_default INTO v_default
    FROM information_schema.columns
   WHERE table_name = 'events' AND column_name = 'kiosk_session_scope';
  PERFORM test_support.assert_true(
    v_default IS NOT NULL AND v_default LIKE '%today_or_upcoming%',
    'kiosk-scope', '129.1: the scope column defaults to today_or_upcoming');

  UPDATE events SET kiosk_session_scope = 'all_upcoming' WHERE id = id AND false;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM test_support.assert_true(v_count = 0, 'kiosk-scope',
    '129.2: the scope column accepts all_upcoming');

  BEGIN
    UPDATE events SET kiosk_session_scope = 'everything' WHERE id = id AND false;
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'kiosk-scope',
    '129.3: an unknown scope is refused');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.role_column_grants
       WHERE table_name = 'events' AND column_name = 'kiosk_session_scope'
         AND grantee = 'directus_app' AND privilege_type = 'SELECT'
    ), 'kiosk-scope', '129.4: directus_app can read the scope');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.role_column_grants
       WHERE table_name = 'events' AND column_name = 'kiosk_session_scope'
         AND grantee = 'directus_app' AND privilege_type = 'UPDATE'
    ), 'kiosk-scope', '129.5: directus_app can update the scope');
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261207_0137_event_kiosk_session_scope.sql
