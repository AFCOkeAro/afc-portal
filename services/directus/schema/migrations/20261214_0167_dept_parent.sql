-- 0167: department parent link (branch -> zone -> area hierarchy).
--
-- A department row names its level above via parent_department: a
-- branch department points at its zone department, which points at
-- the area department (same name/type family, e.g. Usher at branch,
-- zone and area levels). Hierarchy profiles roll leadership up across
-- the chain. SET NULL on delete of the parent (child survives as a
-- standalone row). Idempotent.

DO $$
BEGIN
  IF to_regclass('public.departments') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE departments
    ADD COLUMN IF NOT EXISTS parent_department uuid
      REFERENCES departments(id) ON DELETE SET NULL;
  GRANT SELECT (parent_department), INSERT (parent_department), UPDATE (parent_department)
    ON departments TO directus_app;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    VALUES ('departments', 'parent_department')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
