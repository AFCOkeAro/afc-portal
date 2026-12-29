\i services/directus/schema/migrations/20261218_0190_conference_roster_marks.sql

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_person uuid;
  v_sheet uuid;
  v_mark uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.conference_roster_marks') IS NOT NULL,
    'conference_roster', 'conference_roster_marks table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.conference_roster_marks', 'SELECT')
    AND has_column_privilege('directus_app', 'public.conference_roster_marks', 'status', 'INSERT')
    AND has_table_privilege('directus_app', 'public.conference_roster_marks', 'DELETE'),
    'conference_roster', 'directus_app has roster mark grants');
  INSERT INTO areas (name, code) VALUES ('Test Roster Area', 'TEST-RA-0190') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area, 'Test Roster Zone', 'TEST-RZ-0190') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone, v_area, 'Test Roster Branch', 'TEST-RB-0190') RETURNING id INTO v_branch;
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;
  INSERT INTO attendance_sheets (branch, zone, kind, service_date)
    VALUES (v_branch, v_zone, 'conference_centre', '2026-12-05') RETURNING id INTO v_sheet;
  INSERT INTO conference_roster_marks (sheet, person, branch, status, note)
    VALUES (v_sheet, v_person, v_branch, 'gospel_errand', 'crusade support') RETURNING id INTO v_mark;
  PERFORM test_support.assert_true(
    (SELECT status FROM conference_roster_marks WHERE id = v_mark) = 'gospel_errand',
    'conference_roster', 'absence reason status writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO conference_roster_marks (sheet, person, status) VALUES (''' ||
      v_sheet || ''', ''' || v_person || ''', ''absent'')',
    '23505', 'conference_roster', 'one mark per sheet and person');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO conference_roster_marks (sheet, person, status) VALUES (''' ||
      v_sheet || ''', gen_random_uuid(), ''teleported'')',
    '23514', 'conference_roster', 'unknown roster status is refused');
  DELETE FROM conference_roster_marks WHERE id = v_mark;
  DELETE FROM attendance_sheets WHERE id = v_sheet;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
