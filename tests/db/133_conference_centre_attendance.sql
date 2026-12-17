-- tests/db/133_conference_centre_attendance.sql
\i services/directus/schema/migrations/20261218_0188_conference_centre_attendance.sql
--
-- Migration 0188: conference centre attendance kind + session type checks,
-- per-centre uniqueness and male/female-only session grain.

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_sheet uuid;
  v_session uuid;
BEGIN
  INSERT INTO areas (name, code) VALUES ('Test Conf Area', 'TEST-CA-0188') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area, 'Test Conf Zone', 'TEST-CZ-0188') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone, v_area, 'Test Conf Branch', 'TEST-CB-0188') RETURNING id INTO v_branch;

  INSERT INTO attendance_sheets (branch, zone, kind, service_date, source)
    VALUES (v_branch, v_zone, 'conference_centre', '2026-12-05', 'staff')
    RETURNING id INTO v_sheet;
  PERFORM test_support.assert_true(
    (SELECT kind FROM attendance_sheets WHERE id = v_sheet) = 'conference_centre',
    'conference_centre', 'conference_centre sheet writes');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO attendance_sheets (branch, zone, kind, service_date) VALUES (''' ||
      v_branch || ''', ''' || v_zone || ''', ''not_a_kind'', ''2026-12-05'')',
    '23514', 'conference_centre', 'unknown sheet kind is refused');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO attendance_sheets (branch, zone, kind, service_date) VALUES (''' ||
      v_branch || ''', ''' || v_zone || ''', ''conference_centre'', ''2026-12-05'')',
    '23505', 'conference_centre', 'one conference centre sheet per branch and date');

  INSERT INTO attendance_sessions (branch, zone, session_date, session_type, session_name)
    VALUES (v_branch, v_zone, '2026-12-05', 'conference_centre', 'Prayer — First Saturday')
    RETURNING id INTO v_session;
  PERFORM test_support.assert_true(
    (SELECT session_type FROM attendance_sessions WHERE id = v_session) = 'conference_centre',
    'conference_centre', 'conference centre session type writes');

  DELETE FROM attendance_sessions WHERE id = v_session;
  DELETE FROM attendance_sheets WHERE id = v_sheet;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
