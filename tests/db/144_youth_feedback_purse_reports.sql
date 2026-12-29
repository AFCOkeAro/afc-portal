\i services/directus/schema/migrations/20261218_0199_youth_feedback_purse_reports.sql

DO $$
DECLARE
  v_area uuid; v_zone uuid; v_branch uuid; v_person uuid; v_month uuid; v_fb uuid;
  v_prog uuid; v_acc uuid; v_tx uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name='youth_officers' AND column_name='status')
    AND to_regclass('public.youth_mindshift_feedback') IS NOT NULL,
    'youth_feedback', 'feedback table exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.people','conference_status','UPDATE')
    AND has_table_privilege('directus_app','public.youth_mindshift_feedback','INSERT')
    AND has_column_privilege('directus_app','public.youth_purse_transactions','receipt_file','UPDATE'),
    'youth_feedback', 'new columns and feedback grants exist');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND table_name='youth_mindshift_feedback'
        AND grantee='PUBLIC') = 0,
    'youth_feedback', 'PUBLIC holds nothing on feedback');
  INSERT INTO areas (name, code) VALUES ('Test FB Area','TEST-YFB-0199') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test FB Zone','TEST-YFBZ-0199') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test FB Branch','TEST-YFBB-0199') RETURNING id INTO v_branch;
  INSERT INTO people (first_name) VALUES ('Status') RETURNING id INTO v_person;
  UPDATE people SET conference_status='travelled' WHERE id=v_person;
  PERFORM test_support.assert_true(
    (SELECT conference_status FROM people WHERE id=v_person)='travelled',
    'youth_feedback', 'conference status writes');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE people SET conference_status=''teleported'' WHERE id='''||v_person||'''',
    '23514', 'youth_feedback', 'unknown conference status refused');
  INSERT INTO youth_officers (person, role, scope_level, area, zone, branch, status)
    VALUES (v_person, 'youth_leader', 'branch', v_area, v_zone, v_branch, 'acting');
  PERFORM test_support.assert_true(
    (SELECT status FROM youth_officers WHERE person=v_person)='acting',
    'youth_feedback', 'acting officer status writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_officers (person, role, scope_level, area, zone, branch, status) VALUES ('''||v_person||''',''youth_leader'',''branch'','''||v_area||''','''||v_zone||''','''||v_branch||''',''teleported'')',
    '23514', 'youth_feedback', 'unknown officer status refused');
  INSERT INTO youth_special_programs (title, start_date, male_count, female_count, attendance_count, blessings_salvation, blessings_healing)
    VALUES ('Test Blessing', '2026-12-20', 10, 15, 25, 4, 2) RETURNING id INTO v_prog;
  PERFORM test_support.assert_true(
    (SELECT blessings_salvation FROM youth_special_programs WHERE id=v_prog)=4,
    'youth_feedback', 'special program blessing counts write');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE youth_special_programs SET blessings_healing = -1 WHERE id='''||v_prog||'''',
    '23514', 'youth_feedback', 'negative blessing count refused');
  INSERT INTO youth_purse_accounts (scope_level, branch, name, opening_balance)
    VALUES ('branch', v_branch, 'Test Purse', 1000) RETURNING id INTO v_acc;
  INSERT INTO youth_purse_transactions (account, entry_date, entry_type, amount, receipt_file)
    VALUES (v_acc, '2026-12-10', 'inflow', 500, gen_random_uuid()) RETURNING id INTO v_tx;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM youth_purse_transactions WHERE id=v_tx AND receipt_file IS NOT NULL)=1,
    'youth_feedback', 'purse receipt file stores');
  INSERT INTO youth_mindshift_months (month) VALUES ('2026-12-01') RETURNING id INTO v_month;
  INSERT INTO youth_mindshift_feedback (month, respondent_name, rating, comment)
    VALUES (v_month, 'Guest', 5, 'Great') RETURNING id INTO v_fb;
  PERFORM test_support.assert_true(
    (SELECT rating FROM youth_mindshift_feedback WHERE id=v_fb)=5,
    'youth_feedback', 'public feedback writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_mindshift_feedback (month, rating) VALUES ('''||v_month||''', 9)',
    '23514', 'youth_feedback', 'feedback rating must be 1-5');
  DELETE FROM youth_mindshift_feedback WHERE id=v_fb;
  DELETE FROM youth_mindshift_months WHERE id=v_month;
  DELETE FROM youth_purse_accounts WHERE id=v_acc;
  DELETE FROM youth_special_programs WHERE id=v_prog;
  DELETE FROM youth_officers WHERE person=v_person;
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
