-- 0246: complete the Youth Access custom role policy (board Dec 2026).
--
-- The production Youth Access role already grants the youth/campus/coaching
-- collections through the mm_youth_read_write policy. Youth leaders also
-- need:
--   * person_previous_branches / person_milestones read (profile detail),
--   * nysc_status_transitions read (campus student NYSC edits),
--   * youth_pocs / youth_officers delete (manage POC & officer rows).
-- Also matches the staging role name mm_youth_read_write. Idempotent.

DO $$
DECLARE
  pol uuid;
  spec RECORD;
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL
     OR to_regclass('public.directus_access') IS NULL
     OR to_regclass('public.directus_roles') IS NULL THEN
    RETURN;
  END IF;

  FOR pol IN
    SELECT DISTINCT p.id
    FROM directus_policies p
    WHERE p.name = 'mm_youth_read_write policy'
       OR p.id IN (
         SELECT a.policy
         FROM directus_access a
         JOIN directus_roles r ON r.id = a.role
         WHERE r.name IN ('Youth Access', 'mm_youth_read_write')
       )
  LOOP
    FOR spec IN
      SELECT * FROM (VALUES
        ('person_previous_branches', 'read'),
        ('person_milestones', 'read'),
        ('nysc_status_transitions', 'read'),
        ('youth_pocs', 'delete'),
        ('youth_officers', 'delete')
      ) AS t(collection, action)
    LOOP
      INSERT INTO directus_permissions (policy, collection, action)
      SELECT pol, spec.collection, spec.action
      WHERE NOT EXISTS (
        SELECT 1 FROM directus_permissions pe
        WHERE pe.policy = pol
          AND pe.collection = spec.collection
          AND pe.action = spec.action
      );
    END LOOP;
  END LOOP;
END $$;
