-- 0264: widen special-programme taxonomy for attendance programme reports.
--
-- Phase 1 reports need named special programmes beyond wedding/funeral/concert:
-- Youth Program, Christmas Service, Children's Program, Watch Night, New Year
-- Service, Retreat and Rally. Widen the attendance_sheets.special_program check
-- idempotently; existing rows remain valid.

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_special_program_check CHECK (
    special_program IS NULL OR special_program IN (
      'wedding',
      'concert',
      'youth_program',
      'christmas_service',
      'childrens_program',
      'watch_night',
      'new_year_service',
      'funeral',
      'retreat',
      'rally',
      'other'
    )
  );
