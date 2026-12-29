-- rollback/20261223_0264_special_programme_taxonomy.down.sql
-- Reversal for 20261223_0264_special_programme_taxonomy.sql (batch 62).

DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM attendance_sheets
        WHERE special_program IN (
          'youth_program', 'christmas_service', 'childrens_program',
          'watch_night', 'new_year_service', 'retreat', 'rally'
        )
     ) THEN
    RAISE EXCEPTION
      'refusing to roll back special_program taxonomy: attendance sheets still use the widened programme types. Reclassify them first.';
  END IF;
END $$;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_special_program_check CHECK (
    special_program IS NULL OR special_program IN ('wedding', 'funeral', 'concert', 'other')
  );
