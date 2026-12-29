\i services/directus/schema/migrations/20261218_0203_church_quarterly_reports.sql

DO $$
DECLARE v_area uuid; v_zone uuid; v_branch uuid; v_report uuid; v_ts text;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.church_quarterly_reports') IS NOT NULL,
    'church_quarterly_reports', 'church_quarterly_reports table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.church_quarterly_reports','SELECT')
    AND has_table_privilege('directus_app','public.church_quarterly_reports','INSERT')
    AND has_table_privilege('directus_app','public.church_quarterly_reports','UPDATE')
    AND has_table_privilege('directus_app','public.church_quarterly_reports','DELETE'),
    'church_quarterly_reports', 'directus_app holds CRUD on church_quarterly_reports');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name='church_quarterly_reports') = 0,
    'church_quarterly_reports', 'PUBLIC holds nothing on church_quarterly_reports');
  INSERT INTO areas (name, code) VALUES ('Test CQR Area','TEST-CQR-0203') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test CQR Zone','TEST-CQRZ-0203') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test CQR Branch','TEST-CQRB-0203') RETURNING id INTO v_branch;
  INSERT INTO church_quarterly_reports (branch, zone, quarter)
    VALUES (v_branch, v_zone, '2026-Q4') RETURNING id INTO v_report;
  PERFORM test_support.assert_true(
    (SELECT status = 'draft' AND worship_activities IS NULL AND testimony IS NULL
       FROM church_quarterly_reports WHERE id=v_report),
    'church_quarterly_reports', 'report inserts with optional content fields blank');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema='public' AND table_name='church_quarterly_reports'
        AND column_name IN ('worship_activities','special_programs','outreach_evangelism',
          'welfare_followup','member_care','infrastructure_status','ongoing_projects',
          'recent_projects','challenges','next_quarter_plan','testimony','other_notes')
        AND is_nullable='YES') = 12,
    'church_quarterly_reports', 'all twelve report content fields are nullable');
  UPDATE church_quarterly_reports SET status='submitted', submitted_at=now() WHERE id=v_report;
  PERFORM test_support.assert_true(
    (SELECT status='submitted' FROM church_quarterly_reports WHERE id=v_report),
    'church_quarterly_reports', 'report status update writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO church_quarterly_reports (branch, quarter) VALUES ('''||v_branch||''', ''2026-Q4'')',
    '23505', 'church_quarterly_reports', 'one report per branch and quarter');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO church_quarterly_reports (branch, quarter) VALUES ('''||v_branch||''', ''2026-Q5'')',
    '23514', 'church_quarterly_reports', 'invalid quarter format refused');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE church_quarterly_reports SET status=''teleported'' WHERE id='''||v_report||'''',
    '23514', 'church_quarterly_reports', 'unknown report status refused');
  DELETE FROM church_quarterly_reports WHERE id=v_report;
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
