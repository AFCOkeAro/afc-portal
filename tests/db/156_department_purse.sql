\i services/directus/schema/migrations/20261218_0211_department_purse.sql

DO $$
DECLARE v_area uuid; v_dept uuid; v_acc uuid; v_tx uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.department_purse_accounts') IS NOT NULL
    AND to_regclass('public.department_purse_transactions') IS NOT NULL,
    'department_purse', 'department purse tables exist');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.department_purse_accounts','SELECT')
    AND has_table_privilege('directus_app','public.department_purse_accounts','INSERT')
    AND has_table_privilege('directus_app','public.department_purse_transactions','UPDATE')
    AND has_table_privilege('directus_app','public.department_purse_transactions','DELETE'),
    'department_purse', 'directus_app holds grants on department purse tables');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name IN ('department_purse_accounts','department_purse_transactions')) = 0,
    'department_purse', 'PUBLIC holds nothing on department purse tables');
  INSERT INTO areas (name, code) VALUES ('Test Dept Purse Area','TEST-DPA-0211') RETURNING id INTO v_area;
  INSERT INTO departments (name, code, department_type, area, status)
    VALUES ('Test Group Purse','TEST-DPG-0211','group', v_area, 'active') RETURNING id INTO v_dept;
  INSERT INTO department_purse_accounts (department, name, opening_balance)
    VALUES (v_dept, 'Test Group Purse', 1000) RETURNING id INTO v_acc;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO department_purse_accounts (department) VALUES ('''||v_dept||''')',
    '23505', 'department_purse', 'one purse account per group/department');
  INSERT INTO department_purse_transactions (account, entry_date, entry_type, category, description, amount)
    VALUES (v_acc, '2026-12-18', 'inflow', 'donation', 'Test inflow', 500) RETURNING id INTO v_tx;
  PERFORM test_support.assert_true(
    (SELECT approval_status FROM department_purse_transactions WHERE id=v_tx) = 'pending',
    'department_purse', 'department purse transaction writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO department_purse_transactions (account, entry_date, entry_type, amount) VALUES ('''||v_acc||''',''2026-12-18'',''inflow'',0)',
    '23514', 'department_purse', 'department purse amount must be positive');
  DELETE FROM department_purse_accounts WHERE id=v_acc;
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM department_purse_transactions WHERE id=v_tx),
    'department_purse', 'account delete cascades to transactions');
  DELETE FROM departments WHERE id=v_dept;
  DELETE FROM areas WHERE id=v_area;
END $$;
