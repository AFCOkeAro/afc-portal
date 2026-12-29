-- Rollback for 0109: drop the headquarters mark. The branch data itself is
-- an intentional directory sync and is not reverted to stale seed values.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'branches' AND field = 'headquarters_type';
  END IF;
END $$;

ALTER TABLE branches DROP COLUMN IF EXISTS headquarters_type;
