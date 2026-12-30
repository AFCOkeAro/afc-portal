-- Suite 217: income and departmental-return receipt columns (0303).

\i services/directus/schema/migrations/20261230_0303_income_return_receipts.sql
\i services/directus/schema/migrations/20261230_0303_income_return_receipts.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_income'
        AND column_name = 'receipt' AND data_type = 'uuid'
    ),
    'income_return_receipts', 'event_income.receipt column exists');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_departmental_returns'
        AND column_name = 'receipt' AND data_type = 'uuid'
    ),
    'income_return_receipts', 'event_departmental_returns.receipt column exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_income', 'receipt', 'INSERT')
    AND has_column_privilege('directus_app', 'event_income', 'receipt', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_departmental_returns', 'receipt', 'INSERT')
    AND has_column_privilege('directus_app', 'event_departmental_returns', 'receipt', 'UPDATE'),
    'income_return_receipts', 'directus_app can attach receipts to income and returns');
END $$;

\i services/directus/schema/migrations/rollback/20261230_0303_income_return_receipts.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('event_income', 'event_departmental_returns')
        AND column_name = 'receipt'
    ),
    'income_return_receipts', 'rollback removes the income/return receipt columns');
END $$;

\i services/directus/schema/migrations/20261230_0303_income_return_receipts.sql
