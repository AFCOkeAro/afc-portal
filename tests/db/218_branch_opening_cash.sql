-- Suite 218: branch opening cash balance column (0315).

\i services/directus/schema/migrations/20270101_0315_branch_opening_cash.sql
\i services/directus/schema/migrations/20270101_0315_branch_opening_cash.sql

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'finance_branch_settings'
        AND column_name = 'opening_cash_balance'
        AND data_type = 'numeric'
        AND numeric_precision = 14
        AND numeric_scale = 2
        AND is_nullable = 'NO'
    ),
    'branch_opening_cash', 'opening_cash_balance numeric(14,2) NOT NULL column exists');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'finance_branch_settings', 'opening_cash_balance', 'SELECT')
    AND has_column_privilege('directus_app', 'finance_branch_settings', 'opening_cash_balance', 'INSERT')
    AND has_column_privilege('directus_app', 'finance_branch_settings', 'opening_cash_balance', 'UPDATE'),
    'branch_opening_cash', 'directus_app can read and write opening cash');

  INSERT INTO areas (name, code) VALUES ('Opening Cash Area', 'TEST-OC-AREA') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area, 'Opening Cash Zone', 'TEST-OC-ZONE') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Opening Cash Branch', 'TEST-OC-BR') RETURNING id INTO v_branch;

  INSERT INTO finance_branch_settings (branch, pays_intervention, opening_cash_balance)
    VALUES (v_branch, false, 25000.50);
  PERFORM test_support.assert_true(
    (SELECT opening_cash_balance = 25000.50 FROM finance_branch_settings WHERE branch = v_branch),
    'branch_opening_cash', 'opening cash balance stores a decimal amount');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE finance_branch_settings SET opening_cash_balance = -1 WHERE branch = ''' || v_branch || '''',
    '23514', 'branch_opening_cash', 'negative opening cash refused');

  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
