-- Suite 202: batch 83 branch-only budgets (0276).

\i services/directus/schema/migrations/20261223_0276_branch_only_budgets.sql
\i services/directus/schema/migrations/20261223_0276_branch_only_budgets.sql

DO $$
DECLARE
  v_branch uuid := gen_random_uuid();
  v_budget uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'finance_budgets_scope_type_check'
        AND pg_get_constraintdef(oid) LIKE '%branch%'
        AND pg_get_constraintdef(oid) NOT LIKE '%zone%'
        AND pg_get_constraintdef(oid) NOT LIKE '%area%'
    ),
    'branch_only_budgets', 'finance_budgets scope check accepts branch only');

  INSERT INTO finance_budgets (scope_type, scope_id, fiscal_year)
    VALUES ('branch', v_branch, 2026)
    RETURNING id INTO v_budget;
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM finance_budgets WHERE id = v_budget),
    'branch_only_budgets', 'branch budget row is accepted');

  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_budgets (scope_type, scope_id, fiscal_year) VALUES (''zone'', ''%s'', 2026)', gen_random_uuid()),
    '23514', 'branch_only_budgets', 'zone budget row is refused');
  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_budgets (scope_type, scope_id, fiscal_year) VALUES (''area'', ''%s'', 2026)', gen_random_uuid()),
    '23514', 'branch_only_budgets', 'area budget row is refused');

  DELETE FROM finance_budgets WHERE id = v_budget;
END $$;

\i services/directus/schema/migrations/rollback/20261223_0276_branch_only_budgets.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'finance_budgets_scope_type_check')
    ) LIKE '%zone%',
    'branch_only_budgets', 'rollback restores zone/area scope allowance');
END $$;

\i services/directus/schema/migrations/20261223_0276_branch_only_budgets.sql
