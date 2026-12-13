-- 0153: attendance_sheets audit-column grants (0152 follow-up).
--
-- Directus stamps updated_at on create; the 0152 INSERT grant omitted
-- it, so the first weekly-sheet save failed with permission denied.
-- Grant audit columns for insert/update. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NULL THEN
    RETURN;
  END IF;
  GRANT INSERT (updated_at, created_at) ON attendance_sheets TO directus_app;
  GRANT UPDATE (updated_at, created_at) ON attendance_sheets TO directus_app;
END $$;
