-- 0306: mark conference attendance sheets that are quarterly combined area meetings.
--
-- Some conference attendance rows are the large area-wide quarterly combined
-- meeting (usually the first Saturday of Jan/Apr/Jul/Oct at a rotating centre).
-- Store that classification on the sheet so reports, imports and the weekly
-- conference sheet can distinguish it from ordinary centre attendance.
-- Idempotent. Rollback: rollback/20261231_0306_attendance_quarterly_combined.down.sql

ALTER TABLE attendance_sheets
  ADD COLUMN IF NOT EXISTS is_quarterly_combined boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN attendance_sheets.is_quarterly_combined IS
  'True for a quarterly combined area conference meeting (0306).';

DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NOT NULL THEN
    GRANT SELECT (is_quarterly_combined), INSERT (is_quarterly_combined),
          UPDATE (is_quarterly_combined)
      ON attendance_sheets TO directus_app;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'attendance_sheets', 'is_quarterly_combined'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'attendance_sheets' AND field = 'is_quarterly_combined'
  );
END $$;
