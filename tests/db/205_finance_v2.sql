-- Suite 205: batch 86 finance v2 — automatic summaries, expenses, inflows,
-- transfers, branch settings, late-week approval and no-entry metadata (0281).

\i services/directus/schema/migrations/20261223_0275_finance_real_module.sql
\i services/directus/schema/migrations/20261224_0281_finance_v2.sql

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_account uuid;
  v_other_account uuid;
  v_week uuid;
  v_expense uuid;
  v_transfer uuid;
  v_inflow uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_inflows') IS NOT NULL
    AND to_regclass('public.finance_expenses') IS NOT NULL
    AND to_regclass('public.finance_transfers') IS NOT NULL
    AND to_regclass('public.finance_branch_settings') IS NOT NULL,
    'finance_v2', 'finance v2 tables exist');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'finance_inflows', 'SELECT')
    AND has_table_privilege('directus_app', 'finance_expenses', 'INSERT')
    AND has_table_privilege('directus_app', 'finance_transfers', 'UPDATE')
    AND has_table_privilege('directus_app', 'finance_branch_settings', 'DELETE'),
    'finance_v2', 'directus_app has finance v2 DML grants');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'no_entry')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'approval_status')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'late_approval_required')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'approved_by'),
    'finance_v2', 'weekly remittance no-entry and late approval columns exist');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM finance_accounts
      WHERE scope_level = 'branch' AND sage_code = '630012-00' AND name = 'Bank withdrawal')
    AND EXISTS (SELECT 1 FROM finance_accounts
      WHERE scope_level = 'branch' AND sage_code = '620001-BR' AND name = 'Cash Lodgements'),
    'finance_v2', 'branch workbook transfer accounts seeded');

  INSERT INTO areas (name, code) VALUES ('Finance V2 Area', 'TEST-FV2-AREA') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area, 'Finance V2 Zone', 'TEST-FV2-ZONE') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Finance V2 Branch', 'TEST-FV2-BR') RETURNING id INTO v_branch;
  SELECT id INTO v_other_account FROM finance_accounts
    WHERE scope_level = 'branch' AND section = 'income' AND lower(name) = 'donation' LIMIT 1;

  INSERT INTO finance_branch_settings (branch, pays_intervention)
    VALUES (v_branch, true);
  PERFORM test_support.assert_true(
    (SELECT pays_intervention FROM finance_branch_settings WHERE branch = v_branch),
    'finance_v2', 'branch setting records intervention payer');

  INSERT INTO finance_weekly_remittances
    (branch, period_month, week_no, week_date, bank_amount, cash_amount, tithes_offerings,
     no_entry, late_approval_required, approval_status)
    VALUES (v_branch, DATE '2026-03-01', 1, DATE '2026-03-01', 40000, 10000, 50000,
            false, true, 'pending')
    RETURNING id INTO v_week;
  PERFORM test_support.assert_true(
    (SELECT approval_status = 'pending' AND late_approval_required
       FROM finance_weekly_remittances WHERE id = v_week),
    'finance_v2', 'late week stores pending approval');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE finance_weekly_remittances SET approval_status = ''bogus'' WHERE id = ''' || v_week || '''',
    '23514', 'finance_v2', 'invalid weekly approval status refused');

  INSERT INTO finance_inflows
    (scope_type, scope_id, period_month, entry_date, week_no, account, bank_amount, cash_amount)
    VALUES ('branch', v_branch, DATE '2026-03-01', DATE '2026-03-01', 1,
            v_other_account, 5000, 2000)
    RETURNING id INTO v_inflow;
  PERFORM test_support.assert_true(
    (SELECT bank_amount = 5000 AND cash_amount = 2000 FROM finance_inflows WHERE id = v_inflow),
    'finance_v2', 'other cash inflow stores bank and cash');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE finance_inflows SET bank_amount = -1 WHERE id = ''' || v_inflow || '''',
    '23514', 'finance_v2', 'negative other inflow refused');

  INSERT INTO finance_expenses
    (scope_type, scope_id, period_month, expense_date, account, bank_amount, cash_amount, payee)
    VALUES ('branch', v_branch, DATE '2026-03-01', DATE '2026-03-02', v_other_account, 3000, 1000, 'Vendor')
    RETURNING id INTO v_expense;
  PERFORM test_support.assert_true(
    (SELECT payee = 'Vendor' AND bank_amount = 3000 FROM finance_expenses WHERE id = v_expense),
    'finance_v2', 'expense row stores chart account and bank/cash');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE finance_expenses SET cash_amount = -1 WHERE id = ''' || v_expense || '''',
    '23514', 'finance_v2', 'negative expense cash refused');

  INSERT INTO finance_transfers
    (scope_type, scope_id, period_month, transfer_date, kind, amount, reference)
    VALUES ('branch', v_branch, DATE '2026-03-01', DATE '2026-03-03', 'bank_withdrawal', 7000, 'ATM')
    RETURNING id INTO v_transfer;
  PERFORM test_support.assert_true(
    (SELECT kind = 'bank_withdrawal' AND amount = 7000 FROM finance_transfers WHERE id = v_transfer),
    'finance_v2', 'bank withdrawal transfer stored');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO finance_transfers (scope_type, scope_id, period_month, transfer_date, kind, amount) VALUES (''branch'', ''' || v_branch || ''', DATE ''2026-03-01'', DATE ''2026-03-03'', ''wire'', 10)',
    '23514', 'finance_v2', 'unknown transfer kind refused');

  DELETE FROM finance_transfers WHERE id = v_transfer;
  DELETE FROM finance_expenses WHERE id = v_expense;
  DELETE FROM finance_inflows WHERE id = v_inflow;
  DELETE FROM finance_weekly_remittances WHERE id = v_week;
  DELETE FROM finance_branch_settings WHERE branch = v_branch;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;

\i services/directus/schema/migrations/rollback/20261224_0281_finance_v2.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_inflows') IS NULL
    AND to_regclass('public.finance_expenses') IS NULL
    AND to_regclass('public.finance_transfers') IS NULL
    AND to_regclass('public.finance_branch_settings') IS NULL,
    'finance_v2', 'rollback removes finance v2 tables');
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'approval_status'),
    'finance_v2', 'rollback removes weekly approval metadata');
END $$;

\i services/directus/schema/migrations/20261224_0281_finance_v2.sql
