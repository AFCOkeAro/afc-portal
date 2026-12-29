\i services/directus/schema/migrations/20261218_0216_department_funds_enabled.sql

DO $$
DECLARE v_area uuid; v_dept uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='departments'
        AND column_name='funds_enabled' AND data_type='boolean'
        AND is_nullable='NO' AND column_default='true'
    ),
    'department_funds_enabled', 'departments.funds_enabled defaults to true');
  INSERT INTO areas (name, code) VALUES ('Test Funds Toggle Area','TEST-DFT-0216') RETURNING id INTO v_area;
  INSERT INTO departments (name, code, department_type, area, status)
    VALUES ('Test Funds Toggle Group','TEST-DFTG-0216','group', v_area, 'active')
    RETURNING id INTO v_dept;
  PERFORM test_support.assert_true(
    (SELECT funds_enabled FROM departments WHERE id=v_dept) = true,
    'department_funds_enabled', 'new departments have funds enabled by default');
  UPDATE departments SET funds_enabled = false WHERE id=v_dept;
  PERFORM test_support.assert_true(
    (SELECT funds_enabled FROM departments WHERE id=v_dept) = false,
    'department_funds_enabled', 'funds feature can be turned off');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.departments', 'funds_enabled', 'UPDATE'),
    'department_funds_enabled', 'directus_app can update departments.funds_enabled');
  DELETE FROM departments WHERE id=v_dept;
  DELETE FROM areas WHERE id=v_area;
END $$;
