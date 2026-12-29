-- 0163: restore people.created_at UPDATE protection (0162 correction).
--
-- Suite 106 asserts directus_app may NOT UPDATE people.created_at (the
-- membership-grant posture: the public writer may stamp creation time
-- but never rewrite it). The 0162 blanket audit grant widened that one
-- column; revoke it back. INSERT(created_at) stays as it was.
-- Idempotent.

DO $$
BEGIN
  IF to_regclass('public.people') IS NULL THEN
    RETURN;
  END IF;
  REVOKE UPDATE (created_at) ON people FROM directus_app;
END $$;
