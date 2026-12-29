-- Rollback for 0289_attendance_child_dedications.sql.
-- Refuses while structured child dedications exist so details are not lost.

DO $$
DECLARE
  v_count integer;
BEGIN
  IF to_regclass('public.attendance_sheets') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'attendance_sheets'
      AND column_name = 'child_dedications'
  ) THEN
    SELECT count(*) INTO v_count
    FROM attendance_sheets
    WHERE jsonb_array_length(child_dedications) > 0;
    IF v_count > 0 THEN
      RAISE EXCEPTION
        'refusing to roll back child dedications: attendance_sheets holds % row(s) with recorded dedications. Export/clear them first.',
        v_count;
    END IF;
  END IF;
END $$;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_child_dedications_check;
ALTER TABLE attendance_sheets
  DROP COLUMN IF EXISTS child_dedications;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'attendance_sheets'
      AND field = 'child_dedications';
  END IF;
END $$;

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
