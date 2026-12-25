-- 0289: structured child dedications on weekly Sunday attendance sheets and
-- the Christmas Program special-programme option.
--
-- Child dedications record the child/children (twins/triplets), date of birth,
-- gender and parents (a member selected from People or a non-member typed
-- manually). They belong to the Devotional service record like newcomers and
-- never add to attendance headcounts. child_dedication_count stays in sync as
-- the total number of children recorded.

ALTER TABLE attendance_sheets
  ADD COLUMN IF NOT EXISTS child_dedications jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_child_dedications_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_child_dedications_check
  CHECK (jsonb_typeof(child_dedications) = 'array');

COMMENT ON COLUMN attendance_sheets.child_dedications IS
  'Structured child dedication records for the Sunday sheet (0289): children[], date_of_birth, gender and father/mother member or non-member details.';

GRANT SELECT (child_dedications), INSERT (child_dedications),
      UPDATE (child_dedications)
  ON attendance_sheets TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'attendance_sheets', 'child_dedications'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'attendance_sheets'
      AND field = 'child_dedications'
  );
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
      'christmas_program',
      'childrens_program',
      'watch_night',
      'new_year_service',
      'funeral',
      'retreat',
      'rally',
      'other'
    )
  );
