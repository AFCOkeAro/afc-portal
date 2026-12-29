-- Suite: Birthday Celebration special programme value (migration 0294).
DO $$
DECLARE
  v_branch uuid;
  v_sheet uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'attendance_sheets'::regclass
        AND conname = 'attendance_sheets_special_program_check'
        AND pg_get_constraintdef(oid) LIKE '%birthday_celebration%'
    ),
    'batch123', '0294 allows birthday_celebration on special_program');
  SELECT id INTO v_branch FROM branches LIMIT 1;
  IF v_branch IS NOT NULL THEN
    INSERT INTO attendance_sheets (branch, kind, service_date, special_program)
      VALUES (v_branch, 'special', '2026-12-29', 'birthday_celebration')
      RETURNING id INTO v_sheet;
    PERFORM test_support.assert_true(
      (SELECT special_program FROM attendance_sheets WHERE id = v_sheet) = 'birthday_celebration',
      'batch123', 'birthday celebration sheet stores');
    DELETE FROM attendance_sheets WHERE id = v_sheet;
  END IF;
END $$;
