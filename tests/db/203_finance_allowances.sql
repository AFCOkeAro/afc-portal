-- Suite 203: batch 84 staff allowance schedule (0277).

\i services/directus/schema/migrations/20261223_0277_finance_allowances.sql
\i services/directus/schema/migrations/20261223_0277_finance_allowances.sql

DO $$
DECLARE
  v_row uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_allowances') IS NOT NULL,
    'finance_allowances', 'finance_allowances table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'finance_allowances', 'SELECT')
    AND has_table_privilege('directus_app', 'finance_allowances', 'INSERT')
    AND has_table_privilege('directus_app', 'finance_allowances', 'UPDATE')
    AND has_table_privilege('directus_app', 'finance_allowances', 'DELETE'),
    'finance_allowances', 'directus_app has allowance DML grants');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'finance_allowances_basic_stipend_check'
    ),
    'finance_allowances', 'negative stipend check exists');

  INSERT INTO finance_allowances
    (region, district, serial_no, name, designation, zone_branch,
     basic_stipend, data_allowance, fuel_allowance)
  VALUES
    ('LAGOS', 'OKE-ARO', 1, 'Isaac Daodu', 'Ag. DO', 'Oke-Aro', 0, 20000, 30000)
  RETURNING id INTO v_row;
  PERFORM test_support.assert_true(
    (SELECT data_allowance = 20000 AND fuel_allowance = 30000
       FROM finance_allowances WHERE id = v_row),
    'finance_allowances', 'allowance row stores the workbook amounts');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE finance_allowances SET basic_stipend = -1 WHERE id = ''' || v_row || '''',
    '23514', 'finance_allowances', 'negative allowance amount is refused');

  DELETE FROM finance_allowances WHERE id = v_row;
END $$;

\i services/directus/schema/migrations/rollback/20261223_0277_finance_allowances.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_allowances') IS NULL,
    'finance_allowances', 'rollback removes finance_allowances');
END $$;

\i services/directus/schema/migrations/20261223_0277_finance_allowances.sql
