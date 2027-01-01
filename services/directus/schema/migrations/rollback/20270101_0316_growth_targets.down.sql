-- Guarded rollback for 0316: refuse while growth target rows exist.
DO $$
BEGIN
  IF to_regclass('public.growth_targets') IS NOT NULL
     AND EXISTS (SELECT 1 FROM growth_targets) THEN
    RAISE EXCEPTION 'refusing to roll back 0316: growth target rows exist';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    DELETE FROM directus_permissions WHERE collection = 'growth_targets';
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'growth_targets';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'growth_targets';
  END IF;
END $$;

DROP TABLE IF EXISTS growth_targets;
