-- Suite 190: Telegram attendance sheet source (0259).
\i services/directus/schema/migrations/20261218_0188_conference_centre_attendance.sql
\i services/directus/schema/migrations/20261222_0259_attendance_telegram_source.sql
\i services/directus/schema/migrations/20261222_0259_attendance_telegram_source.sql

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_sheet uuid;
BEGIN
  INSERT INTO areas (name, code)
    VALUES ('Test Telegram Att Area', 'TEST-TA-0259')
    RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code)
    VALUES (v_area, 'Test Telegram Att Zone', 'TEST-TZ-0259')
    RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Test Telegram Att Branch', 'TEST-TB-0259')
    RETURNING id INTO v_branch;

  INSERT INTO attendance_sheets (branch, zone, kind, service_date, source)
    VALUES (v_branch, v_zone, 'special', '2026-12-22', 'telegram')
    RETURNING id INTO v_sheet;
  PERFORM test_support.assert_true(
    (SELECT source FROM attendance_sheets WHERE id = v_sheet) = 'telegram',
    'attendance_telegram_source', 'telegram attendance sheet writes');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO attendance_sheets (branch, zone, kind, service_date, source) VALUES (''' ||
      v_branch || ''', ''' || v_zone || ''', ''special'', ''2026-12-23'', ''carrier_pigeon'')',
    '23514', 'attendance_telegram_source', 'unknown attendance source is refused');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.attendance_sheets'::regclass
        AND conname = 'attendance_sheets_source_check'
        AND pg_get_constraintdef(oid) LIKE '%telegram%'
    ),
    'attendance_telegram_source', 'source check includes telegram');

  DELETE FROM attendance_sheets WHERE id = v_sheet;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
