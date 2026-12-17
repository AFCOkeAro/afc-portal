\i services/directus/schema/migrations/20261218_0197_youth_reports_programs.sql

DO $$
DECLARE
  v_area uuid; v_zone uuid; v_branch uuid; v_person uuid; v_report uuid; v_prog uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.youth_monthly_reports') IS NOT NULL
    AND to_regclass('public.youth_special_programs') IS NOT NULL,
    'youth_reports', 'monthly reports and special programs tables exist');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.youth_monthly_reports','SELECT')
    AND has_table_privilege('directus_app','public.youth_monthly_reports','INSERT')
    AND has_table_privilege('directus_app','public.youth_special_programs','UPDATE')
    AND has_table_privilege('directus_app','public.youth_special_programs','DELETE'),
    'youth_reports', 'directus_app has report/program grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name IN ('youth_monthly_reports','youth_special_programs')) = 0,
    'youth_reports', 'PUBLIC holds nothing on report/program tables');
  INSERT INTO areas (name, code) VALUES ('Test Report Area','TEST-YR-0197') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test Report Zone','TEST-YRZ-0197') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test Report Branch','TEST-YRB-0197') RETURNING id INTO v_branch;
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;
  INSERT INTO youth_officers (person, role, scope_level, area, zone, branch)
    VALUES (v_person, 'youth_usher', 'branch', v_area, v_zone, v_branch);
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM youth_officers WHERE person=v_person AND role='youth_usher') = 1,
    'youth_reports', 'youth usher role accepted');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_officers (person, role, scope_level, area, zone, branch) VALUES ('''||v_person||''',''teleported'',''branch'','''||v_area||''','''||v_zone||''','''||v_branch||''')',
    '23514', 'youth_reports', 'unknown officer role refused');
  INSERT INTO youth_monthly_reports (branch, zone, report_month, youth_service_held, youth_services_count)
    VALUES (v_branch, v_zone, '2026-12-01', true, 4) RETURNING id INTO v_report;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_monthly_reports (branch, report_month) VALUES ('''||v_branch||''',''2026-12-01'')',
    '23505', 'youth_reports', 'one monthly report per branch and month');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE youth_monthly_reports SET status=''teleported'' WHERE id='''||v_report||'''',
    '23514', 'youth_reports', 'unknown report status refused');
  INSERT INTO youth_special_programs (title, program_type, scope_level, branch, zone, start_date, attendance_count, blessings)
    VALUES ('Youth Day', 'youth_day', 'branch', v_branch, v_zone, '2026-12-20', 120, 'Blessed') RETURNING id INTO v_prog;
  PERFORM test_support.assert_true(
    (SELECT attendance_count FROM youth_special_programs WHERE id=v_prog)=120,
    'youth_reports', 'special program writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_special_programs (title, program_type, start_date) VALUES (''Bad'', ''teleported'', ''2026-12-20'')',
    '23514', 'youth_reports', 'unknown program type refused');
  DELETE FROM youth_special_programs WHERE id=v_prog;
  DELETE FROM youth_monthly_reports WHERE id=v_report;
  DELETE FROM youth_officers WHERE person=v_person;
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
