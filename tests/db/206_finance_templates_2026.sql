-- Suite 206: batch 94 approved 2026 finance templates (0285/0286).

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_bank_statements') IS NOT NULL
    AND to_regclass('public.finance_weekly_budgets') IS NOT NULL
    AND to_regclass('public.finance_weekly_budget_requests') IS NOT NULL
    AND to_regclass('public.finance_weekly_cash_certificates') IS NOT NULL
    AND to_regclass('public.finance_requisition_links') IS NOT NULL
    AND to_regclass('public.finance_requisitions') IS NOT NULL,
    'finance_templates', '0285 creates all 2026 finance template tables');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'finance_bank_statements', 'SELECT')
    AND has_table_privilege('directus_app', 'finance_weekly_budgets', 'INSERT')
    AND has_table_privilege('directus_app', 'finance_weekly_budget_requests', 'UPDATE')
    AND has_table_privilege('directus_app', 'finance_weekly_cash_certificates', 'DELETE')
    AND has_table_privilege('directus_app', 'finance_requisition_links', 'UPDATE')
    AND has_table_privilege('directus_app', 'finance_requisitions', 'INSERT'),
    'finance_templates', 'directus_app has DML grants on the template tables');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'finance_bank_statements_bank_account_period_month_key'
    )
    AND EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'finance_weekly_budgets_branch_period_month_key'
    )
    AND EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'finance_requisitions_status_check'
    ),
    'finance_templates', 'uniqueness and status checks cover template tables');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM finance_accounts
      WHERE scope_level = 'area' AND name = 'Area contri transferred to Area joint account'
    )
    AND EXISTS (
      SELECT 1 FROM finance_accounts
      WHERE scope_level = 'area' AND name = 'Area HQ contributions for Area joint activities'
    )
    AND EXISTS (
      SELECT 1 FROM finance_accounts
      WHERE scope_level = 'area' AND name = 'Entertainment-REAL FOOD'
    )
    AND EXISTS (
      SELECT 1 FROM finance_accounts
      WHERE scope_level = 'area' AND name = 'Fuel & Lubricant - Vehicle'
    ),
    'finance_templates', '0286 seeds the added line list and renames');
END $$;
