-- 0182: household single-parent tag + map-safe checks (Dec 2026).
ALTER TABLE households
  ADD COLUMN IF NOT EXISTS single_parent boolean NOT NULL DEFAULT false;

GRANT SELECT (single_parent), INSERT (single_parent), UPDATE (single_parent)
  ON households TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'households', 'single_parent'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'households' AND field = 'single_parent'
  );
END $$;
