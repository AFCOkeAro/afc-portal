\i services/directus/schema/migrations/20261218_0212_proper_case_names.sql

DO $$
DECLARE v_area uuid;
BEGIN
  INSERT INTO areas (name, code) VALUES ('Proper Case Area', 'TEST-PC-0212') RETURNING id INTO v_area;
  INSERT INTO departments (name, code, department_type, area, status)
    VALUES ('UPPER CASE DEPARTMENT 0212', 'TEST-PCD-0212', 'group', v_area, 'active');
  INSERT INTO people (first_name, last_name) VALUES ('UPPERCASE', 'PERSON');
END $$;

\i services/directus/schema/migrations/20261218_0212_proper_case_names.sql

DO $$
DECLARE v_area uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM departments WHERE code = 'TEST-PCD-0212' AND name = 'Upper Case Department 0212'),
    'proper_case_names', 'ALL-CAPS department name normalised to proper case');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM people WHERE first_name = 'Uppercase' AND last_name = 'Person'),
    'proper_case_names', 'ALL-CAPS person names normalised to proper case');
  DELETE FROM departments WHERE code = 'TEST-PCD-0212';
  DELETE FROM areas WHERE code = 'TEST-PC-0212';
END $$;
