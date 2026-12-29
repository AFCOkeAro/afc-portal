-- 0155: attendance_sheets identity-column UPDATE grants (0152 follow-up).
--
-- The weekly-sheet PUT re-saves the full sheet body (branch, kind and
-- service_date included); the 0152 UPDATE grant omitted those identity
-- columns, so re-saving an existing sheet failed with permission
-- denied. Grant them. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NULL THEN
    RETURN;
  END IF;
  GRANT UPDATE (branch, kind, service_date) ON attendance_sheets TO directus_app;
END $$;
