-- Rollback restores the pre-0310 allowed-value list. Converted rows stay as
-- christmas_program because the original childrens_program rows were merged.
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
