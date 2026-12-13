-- 0158: revoke attendance_counts DELETE (restores AFC-468 posture).
--
-- 0157 granted DELETE so weekly-sheet re-saves could replace counts
-- wholesale; the DB control tests (71_attendance_counts.sql) assert
-- the append-only posture instead: directus_app must have NO DELETE on
-- counts. The sheet PUT now upserts and zeroes removed rows, so DELETE
-- is not needed. Revoke it. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.attendance_counts') IS NULL THEN
    RETURN;
  END IF;
  REVOKE DELETE ON attendance_counts FROM directus_app;
END $$;
