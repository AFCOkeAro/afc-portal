-- Suite 204: batch 85 weekly remittance cash + bank columns (0280).

\i services/directus/schema/migrations/20261223_0280_weekly_cash_bank.sql
\i services/directus/schema/migrations/20261223_0280_weekly_cash_bank.sql

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_row uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'bank_amount'
    )
    AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'cash_amount'
    ),
    'weekly_cash_bank', 'weekly remittances carry bank_amount and cash_amount');

  INSERT INTO areas (name, code) VALUES ('Weekly Cash Bank Area', 'TEST-WCB-0280')
    RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area, 'Weekly Cash Bank Zone', 'TEST-WCZ-0280')
    RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Weekly Cash Bank Branch', 'TEST-WCB-BR')
    RETURNING id INTO v_branch;

  INSERT INTO finance_weekly_remittances
    (branch, period_month, week_no, bank_amount, cash_amount, tithes_offerings)
    VALUES (v_branch, DATE '2026-03-01', 1, 50000, 20000, 70000)
    RETURNING id INTO v_row;
  PERFORM test_support.assert_true(
    (SELECT bank_amount = 50000 AND cash_amount = 20000 AND tithes_offerings = 70000
       FROM finance_weekly_remittances WHERE id = v_row),
    'weekly_cash_bank', 'weekly row stores bank and cash separately');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE finance_weekly_remittances SET cash_amount = -1 WHERE id = ''' || v_row || '''',
    '23514', 'weekly_cash_bank', 'negative weekly cash is refused');

  DELETE FROM finance_weekly_remittances WHERE id = v_row;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;

\i services/directus/schema/migrations/rollback/20261223_0280_weekly_cash_bank.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'finance_weekly_remittances' AND column_name = 'bank_amount'
    ),
    'weekly_cash_bank', 'rollback removes weekly bank/cash columns');
END $$;

\i services/directus/schema/migrations/20261223_0280_weekly_cash_bank.sql
