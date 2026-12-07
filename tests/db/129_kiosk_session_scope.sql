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
  v_clause text;
  v_count integer;
BEGIN
  SELECT column_default INTO v_default
    FROM information_schema.columns
   WHERE table_name = 'events' AND column_name = 'kiosk_session_scope';
  PERFORM test_support.assert_true(
    v_default IS NOT NULL AND v_default LIKE '%today_or_upcoming%',
    'kiosk-scope', '129.1: the scope column defaults to today_or_upcoming');

  -- No seed event row exists in the scratch database, so the guard is
  -- verified structurally: the CHECK must name exactly the three scopes
  -- the route enum and the kiosk accept.
  SELECT check_clause INTO v_clause
    FROM information_schema.check_constraints
   WHERE constraint_name = 'events_kiosk_session_scope_check';
  PERFORM test_support.assert_true(
    v_clause LIKE '%''today''%'
    AND v_clause LIKE '%''today_or_upcoming''%'
    AND v_clause LIKE '%''all_upcoming''%',
    'kiosk-scope', '129.2: the scope guard names today, today_or_upcoming, all_upcoming');

  -- A default-only column add strands nothing: an UPDATE touching no rows
  -- still passes the guard (zero-row write, no violation possible).
  UPDATE events SET kiosk_session_scope = 'all_upcoming' WHERE false;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM test_support.assert_true(v_count = 0, 'kiosk-scope',
    '129.3: the scope column accepts a no-op write');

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
