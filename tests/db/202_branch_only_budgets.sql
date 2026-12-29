-- Suite 202: batch 83/85 budget scope checks (0276 branch-only superseded by
-- 0278 branch+area; zone never a budget row).

\i services/directus/schema/migrations/20261223_0276_branch_only_budgets.sql
\i services/directus/schema/migrations/20261223_0278_budget_area_own.sql
\i services/directus/schema/migrations/20261223_0278_budget_area_own.sql

DO $$
DECLARE
  v_branch uuid;
  v_area uuid;
BEGIN
  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'finance_budgets_scope_type_check')
    ) LIKE '%area%'
    AND pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'finance_budgets_scope_type_check')
    ) NOT LIKE '%zone%',
    'budget_scope_final', 'finance_budgets scope check accepts branch and area only');

  INSERT INTO finance_budgets (scope_type, scope_id, fiscal_year)
    VALUES ('branch', gen_random_uuid(), 2026)
    RETURNING scope_id INTO v_branch;
  INSERT INTO finance_budgets (scope_type, scope_id, fiscal_year)
    VALUES ('area', gen_random_uuid(), 2026)
    RETURNING scope_id INTO v_area;
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM finance_budgets WHERE scope_type='branch' AND scope_id=v_branch)
    AND EXISTS (SELECT 1 FROM finance_budgets WHERE scope_type='area' AND scope_id=v_area),
    'budget_scope_final', 'branch and area budget rows are accepted');

  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_budgets (scope_type, scope_id, fiscal_year) VALUES (''zone'', ''%s'', 2026)', gen_random_uuid()),
    '23514', 'budget_scope_final', 'zone budget row is refused');

  DELETE FROM finance_budgets WHERE fiscal_year = 2026;
END $$;

\i services/directus/schema/migrations/rollback/20261223_0278_budget_area_own.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'finance_budgets_scope_type_check')
    ) NOT LIKE '%area%',
    'budget_scope_final', 'rollback 0278 restores branch-only scope');
END $$;

\i services/directus/schema/migrations/rollback/20261223_0276_branch_only_budgets.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'finance_budgets_scope_type_check')
    ) LIKE '%zone%',
    'budget_scope_final', 'rollback 0276 restores original broad scope check');
END $$;

\i services/directus/schema/migrations/20261223_0276_branch_only_budgets.sql
\i services/directus/schema/migrations/20261223_0278_budget_area_own.sql
