-- Suite 196: finance account codes / chart of accounts (0265).

\i services/directus/schema/migrations/20261223_0265_finance_account_codes.sql
\i services/directus/schema/migrations/20261223_0265_finance_account_codes.sql

DO $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_account_codes') IS NOT NULL,
    'finance_account_codes', 'finance_account_codes table exists');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM finance_account_codes WHERE code = 'INC-001') = 1,
    'finance_account_codes', 'starter income account code is seeded idempotently');

  INSERT INTO finance_account_codes (code, name, account_type, category, sort)
    VALUES ('TEST-001', 'Test special fund', 'income', 'Test', 999)
    RETURNING id INTO v_id;

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO finance_account_codes (code, name, account_type) VALUES (''TEST-001'', ''Duplicate'', ''income'')',
    '23505', 'finance_account_codes', 'duplicate account code is refused');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO finance_account_codes (code, name, account_type) VALUES (''TEST-002'', ''Bad type'', ''unknown'')',
    '23514', 'finance_account_codes', 'unknown account type is refused');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO finance_account_codes (code, name, account_type) VALUES (''bad'', ''Lowercase code'', ''income'')',
    '23514', 'finance_account_codes', 'lowercase account code is refused');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'finance_account_codes', 'SELECT')
    AND has_table_privilege('directus_app', 'finance_account_codes', 'DELETE')
    AND has_column_privilege('directus_app', 'finance_account_codes', 'code', 'INSERT')
    AND has_column_privilege('directus_app', 'finance_account_codes', 'account_type', 'INSERT')
    AND has_column_privilege('directus_app', 'finance_account_codes', 'name', 'UPDATE')
    AND has_column_privilege('directus_app', 'finance_account_codes', 'updated_at', 'UPDATE'),
    'finance_account_codes', 'directus_app can manage account codes');

  DELETE FROM finance_account_codes WHERE id = v_id;
END $$;

\i services/directus/schema/migrations/rollback/20261223_0265_finance_account_codes.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.finance_account_codes') IS NULL,
    'finance_account_codes', 'rollback removes the finance_account_codes table');
END $$;

\i services/directus/schema/migrations/20261223_0265_finance_account_codes.sql
