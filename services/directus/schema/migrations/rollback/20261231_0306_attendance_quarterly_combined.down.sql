-- Rollback for 0306_attendance_quarterly_combined.sql.
ALTER TABLE attendance_sheets DROP COLUMN IF EXISTS is_quarterly_combined;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'attendance_sheets' AND field = 'is_quarterly_combined';
  END IF;
END $$;
