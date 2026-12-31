-- Suite 107: Sunday school class and the 1 September academic promotion.
\i services/directus/schema/migrations/20261203_0106_people_class_automation.sql

DO $$
DECLARE
  v_two uuid;
  v_teen uuid;
  v_adult uuid;
  v_basic uuid;
  v_nd uuid;
  v_got text;
  v_prev_academic_start date;
BEGIN
  v_prev_academic_start := (
    CASE WHEN current_date >= make_date(extract(year from current_date)::int, 9, 1)
         THEN make_date(extract(year from current_date)::int, 9, 1)
         ELSE make_date(extract(year from current_date)::int - 1, 9, 1)
    END
  ) - interval '1 year';
  INSERT INTO people (first_name, last_name, date_of_birth)
    VALUES ('Class', 'Two', current_date - interval '2 years')
    RETURNING id INTO v_two;
  INSERT INTO people (first_name, last_name, date_of_birth)
    VALUES ('Class', 'Thirteen', current_date - interval '13 years')
    RETURNING id INTO v_teen;
  INSERT INTO people (first_name, last_name, date_of_birth)
    VALUES ('Class', 'Eighteen', current_date - interval '18 years')
    RETURNING id INTO v_adult;

  PERFORM test_support.assert_equals(
    (SELECT sunday_school_class FROM people WHERE id = v_two),
    'elementary', 'people-class', '107.1: age 2 is elementary');
  PERFORM test_support.assert_equals(
    (SELECT sunday_school_class FROM people WHERE id = v_teen),
    'junior', 'people-class', '107.1: age 13 is junior');
  PERFORM test_support.assert_equals(
    (SELECT sunday_school_class FROM people WHERE id = v_adult),
    'senior', 'people-class', '107.1: age 18 is senior');

  UPDATE people SET date_of_birth = current_date - interval '13 years'
   WHERE id = v_two;
  PERFORM test_support.assert_equals(
    (SELECT sunday_school_class FROM people WHERE id = v_two),
    'junior', 'people-class', '107.1: a DOB edit re-runs the class setter');

  INSERT INTO people (first_name, last_name, education_level, primary_level,
                      education_class_as_of)
    VALUES ('Class', 'BasicThree', 'primary', 'basic_3',
            v_prev_academic_start)
    RETURNING id INTO v_basic;
  INSERT INTO people (first_name, last_name, education_level, post_secondary_level,
                      education_class_as_of)
    VALUES ('Class', 'NDOne', 'post_secondary', 'nd_1',
            v_prev_academic_start)
    RETURNING id INTO v_nd;

  PERFORM afc_refresh_people_classes();

  PERFORM test_support.assert_equals(
    (SELECT primary_level FROM people WHERE id = v_basic),
    'basic_4', 'people-class', '107.2: Basic 3 promotes one step');
  PERFORM test_support.assert_equals(
    (SELECT post_secondary_level FROM people WHERE id = v_nd),
    'nd_2', 'people-class', '107.2: ND 1 promotes to ND 2');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'people', 'sunday_school_class', 'SELECT'),
    'people-class', '107.3: app reads the Sunday school class');

  -- people is retention-managed; leave the synthetic fixtures in place.
END $$;
