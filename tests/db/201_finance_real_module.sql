-- Suite 201: batch 80 real finance module (0275 chart, weekly, statements,
-- budgets, legacy archive migration, rollback guard).

DELETE FROM finance_monthly_statements;
DELETE FROM finance_weekly_remittances;
DELETE FROM finance_budgets;

\i services/directus/schema/migrations/20261223_0275_finance_real_module.sql
\i services/directus/schema/migrations/20261223_0275_finance_real_module.sql

DO $$
DECLARE
  v_account_count integer;
  v_branch_accounts integer;
  v_area_accounts integer;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_accounts') IS NOT NULL
    AND to_regclass('public.finance_weekly_remittances') IS NOT NULL
    AND to_regclass('public.finance_monthly_statements') IS NOT NULL
    AND to_regclass('public.finance_budgets') IS NOT NULL
    AND to_regclass('public.finance_budget_lines') IS NOT NULL,
    'finance_real', '0275 creates the real finance tables');

  SELECT count(*) INTO v_account_count FROM finance_accounts;
  SELECT count(*) INTO v_branch_accounts FROM finance_accounts WHERE scope_level = 'branch';
  SELECT count(*) INTO v_area_accounts FROM finance_accounts WHERE scope_level = 'area';
  PERFORM test_support.assert_true(
    v_account_count = 166,
    'finance_real', '0275 replay after 0286 renames seeds 166 rows (158 base + 0286 additions + 4 old-name replay rows)'
  );
  PERFORM test_support.assert_true(
    v_branch_accounts = 76 AND v_area_accounts = 90,
    'finance_real', 'chart carries branch + area workbook lines');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'finance_accounts', 'SELECT')
    AND has_column_privilege('directus_app', 'finance_weekly_remittances', 'payments', 'INSERT')
    AND has_column_privilege('directus_app', 'finance_monthly_statements', 'lines', 'UPDATE')
    AND has_table_privilege('directus_app', 'finance_budgets', 'DELETE')
    AND has_column_privilege('directus_app', 'finance_budget_lines', 'monthly_phasing', 'INSERT'),
    'finance_real', 'directus_app has the DML grants on the new finance tables');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'finance_weekly_remittances_once'
    )
    AND EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'finance_monthly_statements_once'
    )
    AND EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'finance_budgets_once'
    ),
    'finance_real', 'scope/month/year uniqueness constraints exist');
END $$;

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_account uuid;
  v_account2 uuid;
  v_weekly uuid;
  v_statement uuid;
  v_budget uuid;
BEGIN
  INSERT INTO areas (name, code)
    VALUES ('Finance Test Area', 'TEST-FIN-80')
    RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code)
    VALUES (v_area, 'Finance Test Zone', 'TEST-FZ-80')
    RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Finance Test Branch', 'TEST-FB-80')
    RETURNING id INTO v_branch;
  SELECT id INTO v_account FROM finance_accounts
    WHERE scope_level = 'branch' AND section = 'income'
      AND name = 'Tithes & Offering' LIMIT 1;
  SELECT id INTO v_account2 FROM finance_accounts
    WHERE scope_level = 'branch' AND section = 'recurrent'
    ORDER BY sort_order LIMIT 1;

  INSERT INTO finance_weekly_remittances
    (branch, period_month, week_no, tithes_offerings, payments)
    VALUES (v_branch, DATE '2026-01-01', 1, 50000.00,
      '[{"type":"mf","amount":"5000.00","bank":"Test Bank"}]'::jsonb)
    RETURNING id INTO v_weekly;
  PERFORM test_support.assert_true(
    (SELECT payments->0->>'amount' FROM finance_weekly_remittances WHERE id = v_weekly)
      = '5000.00',
    'finance_real', 'weekly payments JSONB is stored as captured');
  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_weekly_remittances (branch, period_month, week_no, tithes_offerings) VALUES (''%s'', DATE ''2026-01-01'', 1, 100)', v_branch),
    '23505', 'finance_real', 'duplicate branch/month/week is refused');
  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_weekly_remittances (branch, period_month, week_no, tithes_offerings) VALUES (''%s'', DATE ''2026-01-01'', 2, -5)', v_branch),
    '23514', 'finance_real', 'negative weekly income is refused');

  INSERT INTO finance_monthly_statements
    (scope_type, scope_id, period_month, lines, bank_accounts, cash_in_hand)
    VALUES ('branch', v_branch, DATE '2026-01-01',
      jsonb_build_object(v_account::text, jsonb_build_object('bank', '1000.00', 'cash', '250.00')),
      '[]'::jsonb, 250.00)
    RETURNING id INTO v_statement;
  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_monthly_statements (scope_type, scope_id, period_month) VALUES (''branch'', ''%s'', DATE ''2026-01-01'')', v_branch),
    '23505', 'finance_real', 'duplicate scope/month statement is refused');

  INSERT INTO finance_budgets (scope_type, scope_id, fiscal_year)
    VALUES ('branch', v_branch, 2026)
    RETURNING id INTO v_budget;
  INSERT INTO finance_budget_lines (budget, account, amount)
    VALUES (v_budget, v_account, 1200000.00);
  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_budget_lines (budget, account, amount) VALUES (''%s'', ''%s'', 10)', v_budget, v_account),
    '23505', 'finance_real', 'a budget cannot carry two lines for one account');
  PERFORM test_support.assert_raises(NULL,
    format('INSERT INTO finance_budget_lines (budget, account, amount) VALUES (''%s'', ''%s'', -1)', v_budget, v_account2),
    '23514', 'finance_real', 'negative budget amount is refused');

  DELETE FROM finance_monthly_statements WHERE id = v_statement;
  DELETE FROM finance_weekly_remittances WHERE id = v_weekly;
  DELETE FROM finance_budgets WHERE id = v_budget;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;

-- Legacy simplified confirmed records migrate into the statement archive with
-- every original value preserved in reconciliation.legacy.
DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_record uuid;
  v_return uuid;
BEGIN
  INSERT INTO areas (name, code)
    VALUES ('Finance Legacy Area', 'TEST-FLA-80')
    RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code)
    VALUES (v_area, 'Finance Legacy Zone', 'TEST-FLZ-80')
    RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Finance Legacy Branch', 'TEST-FLB-80')
    RETURNING id INTO v_branch;

  INSERT INTO branch_financial_records
    (branch, month, income, intervention, faith_city, currency, status)
    VALUES (v_branch, DATE '2026-08-01', 50000.00, 500.00, 1000.00, 'NGN', 'confirmed')
    RETURNING id INTO v_record;
  INSERT INTO weca_returns
    (branch, financial_record, period, computation_status, formula_version,
     computed_mf, computed_area, computed_savings, computed_intervention,
     computed_faith_city, total_due, confirmed_at)
    VALUES (v_branch, v_record, '2026-08', 'confirmed', 'weca-2026-01',
     5000.00, 2500.00, 2500.00, 500.00, 1000.00, 6500.00, now())
    RETURNING id INTO v_return;

  CREATE TEMP TABLE fixture_finance_legacy AS
    SELECT v_branch AS branch, v_record AS record, v_return AS return_id, v_area AS area;
END $$;

\i services/directus/schema/migrations/20261223_0275_finance_real_module.sql

DO $$
DECLARE
  v_branch uuid;
  v_record uuid;
  v_return uuid;
  v_area uuid;
  v_statement uuid;
BEGIN
  SELECT branch, record, return_id, area
    INTO v_branch, v_record, v_return, v_area
    FROM fixture_finance_legacy LIMIT 1;

  SELECT id INTO v_statement FROM finance_monthly_statements
    WHERE scope_type = 'branch' AND scope_id = v_branch
      AND period_month = DATE '2026-08-01';
  PERFORM test_support.assert_true(
    v_statement IS NOT NULL,
    'finance_real', 'confirmed simplified record migrates into a monthly statement');
  PERFORM test_support.assert_true(
    (SELECT reconciliation->'legacy'->>'income' FROM finance_monthly_statements WHERE id = v_statement)
      = '50000.00'
    AND (SELECT reconciliation->'legacy'->>'computed_mf' FROM finance_monthly_statements WHERE id = v_statement)
      = '5000.00'
    AND (SELECT reconciliation->'legacy'->>'total_due' FROM finance_monthly_statements WHERE id = v_statement)
      = '6500.00',
    'finance_real', 'legacy statement preserves original income, MF and total values');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM finance_monthly_statements
      WHERE scope_type = 'branch' AND scope_id = v_branch
        AND period_month = DATE '2026-08-01') = 1,
    'finance_real', 're-applying 0275 does not duplicate the migrated statement');

  DELETE FROM finance_monthly_statements WHERE id = v_statement;
  DELETE FROM fixture_finance_legacy;
  DELETE FROM weca_returns WHERE id = v_return;
  DELETE FROM branch_financial_records WHERE id = v_record;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = (SELECT id FROM zones WHERE code = 'TEST-FLZ-80');
  DELETE FROM areas WHERE id = v_area;
END $$;

-- Empty rollback removes the module tables; forward file restores them.
DELETE FROM finance_monthly_statements;
DELETE FROM finance_weekly_remittances;
DELETE FROM finance_budgets;
-- 0281 depends on finance_accounts and seeds two transfer accounts; peel it
-- back before testing the 0275 rollback.
\i services/directus/schema/migrations/rollback/20261224_0281_finance_v2.down.sql
DELETE FROM finance_accounts
 WHERE scope_level = 'branch'
   AND sage_code IN ('630012-00', '620001-BR')
   AND name IN ('Bank withdrawal', 'Cash Lodgements');

-- 0286 renames four 0275 lines and adds two new ones. The 0275 replay above
-- re-inserted the four old names; remove those duplicates and peel 0286 before
-- exercising the 0275 rollback guard.
DELETE FROM finance_accounts
 WHERE scope_level = 'area'
   AND name IN (
     'Entertainment',
     'Kitchen Expenses',
     'Fuel & Lubricant (DIESEL)- Generator',
     'Fuel & Lubricant (PMS)- Vehicle'
   );
\i services/directus/schema/migrations/rollback/20261224_0286_bank_statement_lines_2026.down.sql

-- 0285 adds a foreign key to finance_accounts; peel the empty template tables
-- before testing the 0275 rollback (re-applied below).
\i services/directus/schema/migrations/rollback/20261224_0285_finance_templates_2026.down.sql

\i services/directus/schema/migrations/rollback/20261223_0275_finance_real_module.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_accounts') IS NULL
    AND to_regclass('public.finance_weekly_remittances') IS NULL
    AND to_regclass('public.finance_monthly_statements') IS NULL
    AND to_regclass('public.finance_budgets') IS NULL
    AND to_regclass('public.finance_budget_lines') IS NULL,
    'finance_real', 'rollback removes all real finance tables');
  PERFORM test_support.assert_true(
    to_regclass('public.weca_returns') IS NOT NULL
    AND to_regclass('public.branch_financial_records') IS NOT NULL,
    'finance_real', 'rollback keeps the legacy finance tables intact');
END $$;

\i services/directus/schema/migrations/20261223_0275_finance_real_module.sql

\i services/directus/schema/migrations/20261224_0281_finance_v2.sql

\i services/directus/schema/migrations/20261224_0286_bank_statement_lines_2026.sql

\i services/directus/schema/migrations/20261224_0285_finance_templates_2026.sql

\i services/directus/schema/migrations/20261224_0287_cash_certificate_other_inflows.sql

\i services/directus/schema/migrations/20261224_0288_requisition_part_payments.sql
