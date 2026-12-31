-- 0309: super-admin leave request deletion support (Dec 2026).
--
-- 0067 revoked DELETE on leave_requests from directus_app because ordinary
-- leave rows are audited ministry facts. The board now requires a super-admin
-- delete action for erroneous/test rows: the portal route checks the
-- super_admin role before using the server admin token, so restore the table
-- DELETE grant for directus_app and remove the delete permission from every
-- Directus policy except Administrator (Area Admin keeps no delete path).
--
-- Idempotent. Rollback: rollback/20261231_0309_leave_super_admin_delete.down.sql

GRANT DELETE ON leave_requests TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;
  DELETE FROM directus_permissions dp
   USING directus_policies p
   WHERE dp.policy = p.id
     AND dp.collection = 'leave_requests'
     AND dp.action = 'delete'
     AND p.name <> 'Administrator';
END $$;
