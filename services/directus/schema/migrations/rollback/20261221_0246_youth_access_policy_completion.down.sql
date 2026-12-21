-- Rollback 0246: remove the youth-leader policy additions.
DO $$
DECLARE
  pol uuid;
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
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
    DELETE FROM directus_permissions
    WHERE policy = pol
      AND (
        (collection IN ('person_previous_branches', 'person_milestones', 'nysc_status_transitions')
          AND action = 'read')
        OR (collection IN ('youth_pocs', 'youth_officers') AND action = 'delete')
      );
  END LOOP;
END $$;
