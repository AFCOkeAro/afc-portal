-- Rollback 0251: role-based module access.

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'position_module_access';
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'position_module_access';
  END IF;
END $$;

DROP TABLE IF EXISTS position_module_access;
