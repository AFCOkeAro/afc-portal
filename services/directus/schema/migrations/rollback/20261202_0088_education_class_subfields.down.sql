-- Rollback for 0088. Drops the two class sub-fields.
ALTER TABLE people
  DROP COLUMN IF EXISTS primary_level,
  DROP COLUMN IF EXISTS secondary_level;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0088 Directus field metadata removal: directus_fields not present.';
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection='people' AND field IN ('primary_level','secondary_level');
END $$;
