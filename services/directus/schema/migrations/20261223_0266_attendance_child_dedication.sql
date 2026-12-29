-- 0266: child dedication count on weekly Sunday attendance sheets (Phase 3
-- report additions). Recorded alongside the weekly Sunday sheet and summed
-- in the Attendance report additions; never part of attendance headcounts.

ALTER TABLE attendance_sheets
  ADD COLUMN IF NOT EXISTS child_dedication_count integer NOT NULL DEFAULT 0;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_child_dedication_count_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_child_dedication_count_check
  CHECK (child_dedication_count >= 0);

COMMENT ON COLUMN attendance_sheets.child_dedication_count IS
  'Children dedicated during the Sunday service this sheet records (0266). Reported as an addition beside attendance, not added to headcounts.';

GRANT SELECT (child_dedication_count), INSERT (child_dedication_count),
      UPDATE (child_dedication_count)
  ON attendance_sheets TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'attendance_sheets', 'child_dedication_count'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'attendance_sheets'
      AND field = 'child_dedication_count'
  );
END $$;
