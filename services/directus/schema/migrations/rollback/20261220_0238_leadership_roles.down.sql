-- rollback/20261220_0238_leadership_roles.down.sql
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL
     AND to_regclass('public.directus_policies') IS NOT NULL THEN
    DELETE FROM directus_permissions pe
     USING directus_policies pol
     WHERE pe.policy = pol.id
       AND pol.name = 'Area Admin Policy'
       AND pe.collection = 'leadership_positions'
       AND pe.action IN ('create', 'update');
  END IF;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE (collection = 'leadership_positions' AND field IN ('sort_order', 'is_active'))
        OR (collection = 'leadership_appointments' AND field = 'acting');
  END IF;

  IF to_regclass('public.leadership_appointments') IS NOT NULL THEN
    DROP INDEX IF EXISTS leadership_appointments_scope_idx;
    ALTER TABLE leadership_appointments DROP COLUMN IF EXISTS acting;
  END IF;

  IF to_regclass('public.leadership_positions') IS NOT NULL THEN
    DELETE FROM leadership_positions lp
     WHERE lp.key IN (
       'elementary_superintendent', 'avs_outreach_head', 'youth_leader',
       'usher', 'wcs', 'music', 'security', 'sanitation', 'treasurer',
       'secretary'
     )
       AND NOT EXISTS (
         SELECT 1 FROM leadership_appointments la WHERE la.position = lp.id
       );
    ALTER TABLE leadership_positions
      DROP COLUMN IF EXISTS is_active,
      DROP COLUMN IF EXISTS sort_order;
  END IF;
END $$;
