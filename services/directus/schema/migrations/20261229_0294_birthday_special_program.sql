-- 0294: add Birthday Celebration to attendance_sheets special_program values.
-- Idempotent. Rollback: rollback/20261229_0294_birthday_special_program.down.sql
DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE attendance_sheets
    DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check;
  ALTER TABLE attendance_sheets
    ADD CONSTRAINT attendance_sheets_special_program_check CHECK (
      special_program IS NULL OR special_program IN (
        'wedding', 'concert', 'youth_program', 'christmas_service',
        'christmas_program', 'childrens_program', 'watch_night',
        'new_year_service', 'funeral', 'retreat', 'rally',
        'easter_retreat', 'december_retreat', 'october_rally',
        'birthday_celebration', 'other'
      )
    );
END $$;
