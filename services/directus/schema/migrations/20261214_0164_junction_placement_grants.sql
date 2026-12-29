-- 0164: people_departments placement grants for leader sync.
--
-- syncDepartmentLeader stamps branch/zone on the junction row when a
-- leader is promoted/reactivated; directus_app lacked UPDATE on those
-- columns (and INSERT may lack them on older builds), so promoting a
-- member to leader failed permission-denied after the role update.
-- Grant placement columns for insert/update. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.people_departments') IS NULL THEN
    RETURN;
  END IF;
  GRANT INSERT (branch, zone) ON people_departments TO directus_app;
  GRANT UPDATE (branch, zone) ON people_departments TO directus_app;
END $$;
