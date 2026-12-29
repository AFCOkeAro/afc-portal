\i services/directus/schema/migrations/20261218_0196_youth_initiatives.sql

DO $$
DECLARE
  v_person uuid; v_month uuid; v_item uuid; v_enroll uuid; v_area uuid; v_zone uuid; v_branch uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.youth_mindshift_months') IS NOT NULL
    AND to_regclass('public.youth_mindshift_checklist') IS NOT NULL
    AND to_regclass('public.youth_book_club_quarters') IS NOT NULL
    AND to_regclass('public.youth_campus_sessions') IS NOT NULL
    AND to_regclass('public.youth_digital_skills_enrollments') IS NOT NULL,
    'youth_initiatives', 'initiative tables exist');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.youth_mindshift_months','SELECT')
    AND has_table_privilege('directus_app','public.youth_book_club_quarters','INSERT')
    AND has_table_privilege('directus_app','public.youth_campus_sessions','UPDATE')
    AND has_table_privilege('directus_app','public.youth_digital_skills_enrollments','DELETE'),
    'youth_initiatives', 'directus_app has initiative grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name IN ('youth_mindshift_months','youth_mindshift_checklist',
          'youth_book_club_quarters','youth_campus_sessions',
          'youth_digital_skills_enrollments')) = 0,
    'youth_initiatives', 'PUBLIC holds nothing on initiative tables');

  INSERT INTO youth_mindshift_months (month, theme, feedback_score)
    VALUES ('2026-12-01', 'Purpose', 4) RETURNING id INTO v_month;
  INSERT INTO youth_mindshift_checklist (month, item, position)
    VALUES (v_month, 'Confirm venue', 1) RETURNING id INTO v_item;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_mindshift_months (month) VALUES (''2026-12-01'')',
    '23505', 'youth_initiatives', 'one MINDShift record per month');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE youth_mindshift_months SET feedback_score = 9 WHERE id = ''' || v_month || '''',
    '23514', 'youth_initiatives', 'feedback score must be 1-5');

  INSERT INTO youth_book_club_quarters (quarter, book_title)
    VALUES ('2027-Q1', 'Knowing God') RETURNING id INTO v_item;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM youth_book_club_quarters WHERE quarter='2027-Q1') = 1,
    'youth_initiatives', 'book club quarter writes');

  INSERT INTO areas (name, code) VALUES ('Test Init Area','TEST-YI-0196') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test Init Zone','TEST-YIZ-0196') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test Init Branch','TEST-YIB-0196') RETURNING id INTO v_branch;
  INSERT INTO youth_campus_sessions (title, session_type, category, session_date, branch, zone)
    VALUES ('Inter-campus games', 'games', 'other', '2027-01-15', v_branch, v_zone);
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;
  INSERT INTO youth_digital_skills_enrollments (person, cohort, laptop_lent)
    VALUES (v_person, 'Cohort A', true) RETURNING id INTO v_enroll;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_digital_skills_enrollments (person, cohort) VALUES (''' || v_person || ''', ''Cohort A'')',
    '23505', 'youth_initiatives', 'one enrolment per person and cohort');

  DELETE FROM youth_digital_skills_enrollments WHERE id = v_enroll;
  DELETE FROM youth_campus_sessions WHERE branch = v_branch;
  DELETE FROM youth_book_club_quarters WHERE quarter='2027-Q1';
  DELETE FROM youth_mindshift_months WHERE id = v_month;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
