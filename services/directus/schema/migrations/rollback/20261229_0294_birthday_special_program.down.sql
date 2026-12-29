-- Rollback for 0294 Birthday Celebration special_program value.
-- Refuses while birthday_celebration rows exist so the evidence is not silently
-- rejected by the restored constraint.
DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NOT NULL
     AND EXISTS (SELECT 1 FROM attendance_sheets WHERE special_program = 'birthday_celebration') THEN
    RAISE EXCEPTION
      'refusing to roll back 0294: attendance_sheets still holds birthday_celebration rows.'
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;
ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_special_program_check CHECK (
    special_program IS NULL OR special_program IN (
      'wedding', 'concert', 'youth_program', 'christmas_service',
      'christmas_program', 'childrens_program', 'watch_night',
      'new_year_service', 'funeral', 'retreat', 'rally',
      'easter_retreat', 'december_retreat', 'october_rally', 'other'
    )
  );
