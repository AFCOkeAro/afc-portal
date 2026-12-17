\i services/directus/schema/migrations/20261218_0200_youth_workflow_subjects.sql

DO $$
DECLARE
  v_area uuid; v_zone uuid; v_branch uuid; v_person uuid; v_prog uuid;
  v_acc uuid; v_tx uuid; v_profile uuid; v_officer uuid; v_poc uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.youth_checklist_templates') IS NOT NULL
    AND to_regclass('public.youth_checklist_history') IS NOT NULL,
    'youth_workflow', 'checklist template/history tables exist');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.youth_purse_transactions','approval_status','UPDATE')
    AND has_column_privilege('directus_app','public.coaching_facilitators','subjects','UPDATE')
    AND has_column_privilege('directus_app','public.people','waec_subjects','UPDATE')
    AND has_column_privilege('directus_app','public.youth_profiles','checklist_year','UPDATE')
    AND has_column_privilege('directus_app','public.youth_pocs','youth_officer','UPDATE'),
    'youth_workflow', 'new column grants exist');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name IN ('youth_checklist_templates','youth_checklist_history')) = 0,
    'youth_workflow', 'PUBLIC holds nothing on checklist tables');
  INSERT INTO areas (name, code) VALUES ('Test WF Area','TEST-YWF-0200') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test WF Zone','TEST-YWFZ-0200') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test WF Branch','TEST-YWFB-0200') RETURNING id INTO v_branch;
  INSERT INTO people (first_name, last_name, waec_subjects, utme_subjects)
    VALUES ('Workflow', 'Tester', '["English Language","Mathematics"]'::jsonb, '["Use of English"]'::jsonb)
    RETURNING id INTO v_person;
  PERFORM test_support.assert_true(
    (SELECT waec_subjects FROM people WHERE id=v_person) @> '["Mathematics"]'::jsonb,
    'youth_workflow', 'WAEC subjects write');
  INSERT INTO coaching_programmes (name, exam, year)
    VALUES ('Both exam programme', 'both', 2027) RETURNING id INTO v_prog;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO coaching_programmes (name, exam) VALUES (''Bad'', ''teleported'')',
    '23514', 'youth_workflow', 'unknown programme exam refused');
  INSERT INTO coaching_facilitators (person, programme, subject, subjects, all_subjects)
    VALUES (v_person, v_prog, 'English Language', '["English Language","Mathematics"]'::jsonb, false);
  PERFORM test_support.assert_true(
    (SELECT subjects FROM coaching_facilitators WHERE person=v_person AND programme=v_prog) @> '["Mathematics"]'::jsonb,
    'youth_workflow', 'facilitator multi-subjects write');
  INSERT INTO coaching_students (programme, person, subjects)
    VALUES (v_prog, v_person, '["English Language"]'::jsonb) RETURNING id INTO v_profile;
  PERFORM test_support.assert_true(
    (SELECT subjects FROM coaching_students WHERE id=v_profile) = '["English Language"]'::jsonb,
    'youth_workflow', 'coaching student subjects write');
  DELETE FROM coaching_students WHERE id=v_profile;
  INSERT INTO youth_profiles (person, branch, zone, checklist_year)
    VALUES (v_person, v_branch, v_zone, 2027) RETURNING id INTO v_profile;
  INSERT INTO youth_checklist_templates (year, groups)
    VALUES (2027, '[{"key":"documents","title":"Documents","items":[{"key":"doc.nin","label":"NIN"}]}]'::jsonb);
  INSERT INTO youth_checklist_history (profile, year, checklist)
    VALUES (v_profile, 2026, '{"doc.nin":true}'::jsonb);
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_checklist_history (profile, year) VALUES ('''||v_profile||''', 2026)',
    '23505', 'youth_workflow', 'one history row per profile/year');
  INSERT INTO youth_officers (person, role, scope_level, area, zone, branch, status)
    VALUES (v_person, 'youth_leader', 'branch', v_area, v_zone, v_branch, 'active')
    RETURNING id INTO v_officer;
  INSERT INTO youth_pocs (name, role, person, branch, zone, youth_officer, source)
    VALUES ('Workflow Tester', 'branch_youth_leader', v_person, v_branch, v_zone, v_officer, 'youth_officer')
    RETURNING id INTO v_poc;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_pocs (name, role, person, youth_officer, source) VALUES (''Dup'',''other'','''||v_person||''','''||v_officer||''',''youth_officer'')',
    '23505', 'youth_workflow', 'one auto POC per youth officer');
  INSERT INTO youth_purse_accounts (scope_level, branch, opening_balance)
    VALUES ('branch', v_branch, 100) RETURNING id INTO v_acc;
  INSERT INTO youth_purse_transactions (account, entry_date, entry_type, amount, approval_status, approved_by_name)
    VALUES (v_acc, '2026-12-10', 'outflow', 20, 'approved', 'Benjamin Ahmed') RETURNING id INTO v_tx;
  PERFORM test_support.assert_raises(NULL,
    'UPDATE youth_purse_transactions SET approval_status=''teleported'' WHERE id='''||v_tx||'''',
    '23514', 'youth_workflow', 'unknown purse approval status refused');
  DELETE FROM youth_purse_accounts WHERE id=v_acc;
  DELETE FROM youth_checklist_history WHERE profile=v_profile;
  DELETE FROM youth_profiles WHERE id=v_profile;
  DELETE FROM coaching_facilitators WHERE person=v_person AND programme=v_prog;
  DELETE FROM coaching_programmes WHERE id=v_prog;
  DELETE FROM youth_pocs WHERE id=v_poc;
  DELETE FROM youth_officers WHERE id=v_officer;
  DELETE FROM youth_checklist_templates WHERE year=2027;
  PERFORM test_support.as_role('directus_migrator', format('DELETE FROM people WHERE id = %L', v_person));
  PERFORM test_support.as_role(NULL, 'SELECT 1');
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
