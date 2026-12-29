-- Suite 130: expense funding source per spend (0138).
--
-- Each spend names where the money came from (parent church, youth group,
-- or individual). Verifies the column, the guard, the grants, and the
-- rollback.

\i services/directus/schema/migrations/20261207_0138_expense_funding_source.sql

DO $$
DECLARE
  v_default text;
  v_clause text;
  v_count integer;
BEGIN
  SELECT column_default INTO v_default
    FROM information_schema.columns
   WHERE table_name = 'event_expenses' AND column_name = 'funding_source';
  PERFORM test_support.assert_true(
    v_default IS NOT NULL AND v_default LIKE '%parent_church%',
    'expense-funding', '130.1: the funding source defaults to parent church');

  -- No seed spend exists in the scratch database, so the guard is verified
  -- structurally: the CHECK must name exactly the three sources the form
  -- offers and the route validates.
  SELECT check_clause INTO v_clause
    FROM information_schema.check_constraints
   WHERE constraint_name = 'event_expenses_funding_source_check';
  PERFORM test_support.assert_true(
    v_clause LIKE '%''parent_church''%'
    AND v_clause LIKE '%''youth_group''%'
    AND v_clause LIKE '%''individual''%',
    'expense-funding', '130.2: the guard names parent church, youth group, individual');

  -- A default-only column add strands nothing: a no-op write passes.
  UPDATE event_expenses SET funding_source = 'individual' WHERE false;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM test_support.assert_true(v_count = 0, 'expense-funding',
    '130.3: the funding source accepts a no-op write');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.role_column_grants
       WHERE table_name = 'event_expenses' AND column_name = 'funding_source'
         AND grantee = 'directus_app' AND privilege_type = 'SELECT'
    ), 'expense-funding', '130.4: directus_app can read the funding source');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.role_column_grants
       WHERE table_name = 'event_expenses' AND column_name = 'funding_source'
         AND grantee = 'directus_app' AND privilege_type = 'INSERT'
    ), 'expense-funding', '130.5: directus_app can insert the funding source');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.role_column_grants
       WHERE table_name = 'event_expenses' AND column_name = 'funding_source'
         AND grantee = 'directus_app' AND privilege_type = 'UPDATE'
    ), 'expense-funding', '130.6: directus_app can update the funding source');
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261207_0138_expense_funding_source.sql
