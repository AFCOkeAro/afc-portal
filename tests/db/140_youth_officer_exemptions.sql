\i services/directus/schema/migrations/20261218_0195_youth_officer_exemptions.sql

DO $$
DECLARE
  v_area uuid; v_zone uuid; v_branch uuid; v_ex uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.youth_officer_exemptions') IS NOT NULL
    AND has_table_privilege('directus_app','public.youth_officer_exemptions','SELECT')
    AND has_table_privilege('directus_app','public.youth_officer_exemptions','INSERT'),
    'youth_officers', 'exemptions table exists with grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND table_name='youth_officer_exemptions'
        AND grantee='PUBLIC') = 0,
    'youth_officers', 'PUBLIC holds nothing on exemptions');
  INSERT INTO areas (name, code) VALUES ('Test Exempt Area','TEST-OE-0195') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test Exempt Zone','TEST-OEZ-0195') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test Exempt Branch','TEST-OEB-0195') RETURNING id INTO v_branch;
  INSERT INTO youth_officer_exemptions (scope_level, branch, reason)
    VALUES ('branch', v_branch, 'No youth fellowship yet') RETURNING id INTO v_ex;
  PERFORM test_support.assert_true(
    (SELECT reason FROM youth_officer_exemptions WHERE id=v_ex)='No youth fellowship yet',
    'youth_officers', 'branch exemption writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_officer_exemptions (scope_level, branch, reason) VALUES (''branch'', ''' || v_branch || ''', ''dup'')',
    '23505', 'youth_officers', 'one exemption per scope entity');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_officer_exemptions (scope_level, area, branch, reason) VALUES (''branch'', ''' || v_area || ''', ''' || v_branch || ''', ''bad'')',
    '23514', 'youth_officers', 'exemption placement must match scope level');
  DELETE FROM youth_officer_exemptions WHERE id=v_ex;
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
