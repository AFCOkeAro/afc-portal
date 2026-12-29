-- tests/db/132_youth_officers.sql
--
-- Migration 0187: youth officers, campus_students.home_officer, contact-log
-- summary/other fields and POC role cleanup. Verifies shape, checks, grants
-- and the parent-zone marker constraint.


DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_person uuid;
  v_officer uuid;
  v_poc uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.youth_officers') IS NOT NULL, 'youth_officers',
    'youth_officers table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.youth_officers', 'SELECT')
    AND has_column_privilege('directus_app', 'public.youth_officers', 'person', 'INSERT')
    AND has_column_privilege('directus_app', 'public.youth_officers', 'is_zone_officer', 'UPDATE')
    AND has_table_privilege('directus_app', 'public.youth_officers', 'DELETE'),
    'youth_officers', 'directus_app has officer read/insert/update/delete grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'youth_officers'
        AND grantee = 'PUBLIC') = 0,
    'youth_officers', 'PUBLIC holds nothing on youth_officers');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'campus_students'
               AND column_name = 'home_officer')
    AND has_column_privilege('directus_app', 'public.campus_students', 'home_officer', 'INSERT')
    AND has_column_privilege('directus_app', 'public.campus_students', 'home_officer', 'UPDATE'),
    'youth_officers', 'campus_students.home_officer exists and is writable (0187)');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'undergraduate_contact_logs'
               AND column_name = 'summary_note')
    AND EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'undergraduate_contact_logs'
               AND column_name = 'other_mode_detail')
    AND has_column_privilege('directus_app', 'public.undergraduate_contact_logs', 'summary_note', 'INSERT')
    AND has_column_privilege('directus_app', 'public.undergraduate_contact_logs', 'other_mode_detail', 'UPDATE'),
    'youth_officers', 'contact-log summary_note/other_mode_detail exist and are writable');

  INSERT INTO areas (name, code) VALUES ('Test Youth Area', 'TEST-YA-0187') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area, 'Test Youth Zone', 'TEST-YZ-0187') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone, v_area, 'Test Youth Branch', 'TEST-YB-0187') RETURNING id INTO v_branch;
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;

  INSERT INTO youth_officers (person, role, scope_level, area, zone, branch, is_zone_officer)
    VALUES (v_person, 'youth_leader', 'branch', v_area, v_zone, v_branch, true)
    RETURNING id INTO v_officer;
  PERFORM test_support.assert_true(
    (SELECT is_zone_officer FROM youth_officers WHERE id = v_officer) = true,
    'youth_officers', 'a branch officer can be marked parent zone officer');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_officers (person, role, scope_level, area, zone, branch, is_zone_officer) VALUES (''' ||
      v_person || ''', ''secretary'', ''zone'', ''' || v_area || ''', ''' || v_zone || ''', NULL, true)',
    '23514', 'youth_officers', 'is_zone_officer is branch-only');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_officers (person, role, scope_level, area, zone, branch) VALUES (''' ||
      v_person || ''', ''secretary'', ''branch'', ''' || v_area || ''', ''' || v_zone || ''', NULL)',
    '23514', 'youth_officers', 'branch scope requires a branch');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_officers (person, role, scope_level, area) VALUES (''' ||
      v_person || ''', ''tutor'', ''area'', ''' || v_area || ''')',
    '23514', 'youth_officers', 'only known youth officer roles are accepted');

  INSERT INTO youth_pocs (person, name, role) VALUES (v_person, 'Test POC', 'admissions_officer')
    RETURNING id INTO v_poc;
  PERFORM test_support.assert_true(
    (SELECT role FROM youth_pocs WHERE id = v_poc) = 'admissions_officer',
    'youth_officers', 'new POC role writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_pocs (person, name, role) VALUES (''' ||
      v_person || ''', ''Old POC'', ''tutor'')',
    '23514', 'youth_officers', 'retired tutor role is refused on youth_pocs');
  DELETE FROM youth_pocs WHERE id = v_poc;
  DELETE FROM youth_officers WHERE id = v_officer;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
