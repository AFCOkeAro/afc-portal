-- 0154: attendance_counts placement grants (0152 follow-up).
--
-- Weekly-sheet saves stamp branch/zone onto counts rows (policy scoping
-- parity with sessions); the existing directus_app INSERT/UPDATE column
-- grants on attendance_counts predate that denormalisation (the kiosk
-- writer never sends branch/zone), so sheet saves failed with
-- permission denied. Grant the placement columns. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.attendance_counts') IS NULL THEN
    RETURN;
  END IF;
  GRANT INSERT (branch, zone) ON attendance_counts TO directus_app;
  GRANT UPDATE (branch, zone) ON attendance_counts TO directus_app;
END $$;
