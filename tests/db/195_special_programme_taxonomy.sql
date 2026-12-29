-- Suite 195: widened special-programme taxonomy for programme reports (0264).

\i services/directus/schema/migrations/20261223_0264_special_programme_taxonomy.sql
\i services/directus/schema/migrations/20261223_0264_special_programme_taxonomy.sql

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_sheet uuid;
BEGIN
  INSERT INTO areas (name, code)
    VALUES ('Test Programme Report Area', 'TEST-PR-0264')
    RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code)
    VALUES (v_area, 'Test Programme Report Zone', 'TEST-PZ-0264')
    RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Test Programme Report Branch', 'TEST-PB-0264')
    RETURNING id INTO v_branch;

  INSERT INTO attendance_sheets (branch, zone, kind, service_date, special_program, special_note)
    VALUES (v_branch, v_zone, 'special', '2026-12-23', 'retreat', 'Annual Retreat')
    RETURNING id INTO v_sheet;

  PERFORM test_support.assert_true(
    (SELECT special_program FROM attendance_sheets WHERE id = v_sheet) = 'retreat',
    'special_programme_taxonomy', 'retreat is accepted by the special_program check');

  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'attendance_sheets_special_program_check')
    ) LIKE '%youth_program%'
    AND pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'attendance_sheets_special_program_check')
    ) LIKE '%rally%',
    'special_programme_taxonomy', 'check includes youth_program and rally');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE attendance_sheets SET special_program = ''unknown_program'' WHERE id = ''' ||
      v_sheet || '''',
    '23514', 'special_programme_taxonomy', 'unknown special programme is refused');

  DELETE FROM attendance_sheets WHERE id = v_sheet;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;

\i services/directus/schema/migrations/rollback/20261223_0264_special_programme_taxonomy.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'attendance_sheets_special_program_check')
    ) NOT LIKE '%retreat%',
    'special_programme_taxonomy', 'rollback restores the previous special programme check');
END $$;

\i services/directus/schema/migrations/20261223_0264_special_programme_taxonomy.sql
