\i services/directus/schema/migrations/20261218_0214_proper_case_lowercase_names.sql

DO $$
DECLARE v_area uuid;
BEGIN
  INSERT INTO areas (name, code) VALUES ('Lower Case Area', 'TEST-LC-0214') RETURNING id INTO v_area;
  INSERT INTO departments (name, code, department_type, area, status)
    VALUES ('lower case department 0214', 'TEST-LCD-0214', 'group', v_area, 'active');
  INSERT INTO people (first_name, last_name) VALUES ('oluwafikunayomi', 'olomola');
END $$;

\i services/directus/schema/migrations/20261218_0214_proper_case_lowercase_names.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM departments WHERE code = 'TEST-LCD-0214' AND name = 'Lower Case Department 0214'),
    'proper_case_lowercase', 'all-lowercase department name normalised to proper case');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM people WHERE first_name = 'Oluwafikunayomi' AND last_name = 'Olomola'),
    'proper_case_lowercase', 'all-lowercase person names normalised to proper case');
  DELETE FROM departments WHERE code = 'TEST-LCD-0214';
  DELETE FROM areas WHERE code = 'TEST-LC-0214';
END $$;
