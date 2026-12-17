\i services/directus/schema/migrations/20261218_0198_youth_purse.sql

DO $$
DECLARE
  v_area uuid; v_zone uuid; v_branch uuid; v_acc uuid; v_tx uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.youth_purse_accounts') IS NOT NULL
    AND to_regclass('public.youth_purse_transactions') IS NOT NULL,
    'youth_purse', 'youth purse tables exist');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.youth_purse_accounts','SELECT')
    AND has_table_privilege('directus_app','public.youth_purse_accounts','INSERT')
    AND has_table_privilege('directus_app','public.youth_purse_transactions','UPDATE')
    AND has_table_privilege('directus_app','public.youth_purse_transactions','DELETE'),
    'youth_purse', 'directus_app has purse grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name IN ('youth_purse_accounts','youth_purse_transactions')) = 0,
    'youth_purse', 'PUBLIC holds nothing on purse tables');
  INSERT INTO areas (name, code) VALUES ('Test Purse Area','TEST-YP-0198') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test Purse Zone','TEST-YPZ-0198') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test Purse Branch','TEST-YPB-0198') RETURNING id INTO v_branch;
  INSERT INTO youth_purse_accounts (scope_level, branch, name, opening_balance)
    VALUES ('branch', v_branch, 'Branch purse', 5000) RETURNING id INTO v_acc;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_purse_accounts (scope_level, branch) VALUES (''branch'', '''||v_branch||''')',
    '23505', 'youth_purse', 'one purse account per scope entity');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_purse_accounts (scope_level, area, branch) VALUES (''branch'', '''||v_area||''', '''||v_branch||''')',
    '23514', 'youth_purse', 'purse account placement must match scope');
  INSERT INTO youth_purse_transactions (account, entry_date, entry_type, category, description, amount)
    VALUES (v_acc, '2026-12-10', 'inflow', 'donation', 'Test inflow', 2500) RETURNING id INTO v_tx;
  PERFORM test_support.assert_true(
    (SELECT amount FROM youth_purse_transactions WHERE id=v_tx) = 2500,
    'youth_purse', 'purse transaction writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_purse_transactions (account, entry_date, entry_type, amount) VALUES ('''||v_acc||''',''2026-12-10'',''inflow'',0)',
    '23514', 'youth_purse', 'purse amount must be positive');
  DELETE FROM youth_purse_accounts WHERE id=v_acc;
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM youth_purse_transactions WHERE id=v_tx),
    'youth_purse', 'account delete cascades to transactions');
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
