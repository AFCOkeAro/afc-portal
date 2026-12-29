-- 0157: attendance_counts DELETE grant for weekly-sheet re-saves.
--
-- The weekly-sheet PUT replaces a session's counts wholesale (delete +
-- re-insert) so corrections are exact; directus_app had no DELETE on
-- attendance_counts (the kiosk writer only upserts), so re-saving a
-- sheet failed with permission denied. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.attendance_counts') IS NULL THEN
    RETURN;
  END IF;
  GRANT DELETE ON attendance_counts TO directus_app;
END $$;
