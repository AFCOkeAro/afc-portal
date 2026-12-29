-- Rollback for 0097: drop the annual verification stamp.
ALTER TABLE people DROP COLUMN IF EXISTS profile_verified_at;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261202_0097 Directus field metadata removal.';
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection = 'people' AND field = 'profile_verified_at';
END $$;
