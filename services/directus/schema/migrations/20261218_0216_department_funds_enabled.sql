-- 0216: per-group/department funds feature toggle (Dec 2026).
-- When false, the group/department purse feature is hidden and its APIs are
-- disabled. Existing groups/departments default to enabled.

ALTER TABLE departments
  ADD COLUMN IF NOT EXISTS funds_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN departments.funds_enabled IS
  'Whether the Group & Department purse feature is turned on for this group/department (0216).';

-- departments has column-level INSERT/UPDATE grants for directus_app; the new
-- column needs its own UPDATE grant or toggling funds fails at the API.
GRANT UPDATE (funds_enabled) ON departments TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'departments', 'funds_enabled'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'departments' AND field = 'funds_enabled'
  );
END $$;
