-- 0270: outreach locations status + new school categories (batch 76).
--
-- Adds active/inactive lifecycle so mission fields can be retired without
-- deleting their secretary history, and extends the category set with
-- combined primary/secondary and nursery-based schools.

ALTER TABLE outreach_locations
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

ALTER TABLE outreach_locations
  DROP CONSTRAINT IF EXISTS outreach_locations_status_check;
ALTER TABLE outreach_locations
  ADD CONSTRAINT outreach_locations_status_check
  CHECK (status IN ('active', 'inactive'));

ALTER TABLE outreach_locations
  DROP CONSTRAINT IF EXISTS outreach_locations_category_check;
ALTER TABLE outreach_locations
  ADD CONSTRAINT outreach_locations_category_check
  CHECK (category IN (
    'primary_school',
    'secondary_school',
    'primary_secondary',
    'nursery_primary',
    'nursery_only',
    'prison',
    'skills_centre',
    'hospital',
    'other'
  ));

COMMENT ON COLUMN outreach_locations.status IS
  'Active/inactive lifecycle for an AVS mission field (0270); inactive fields keep their secretary history.';

CREATE INDEX IF NOT EXISTS outreach_locations_status_idx
  ON outreach_locations (status);

GRANT SELECT (status), INSERT (status), UPDATE (status)
  ON outreach_locations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'outreach_locations', 'status'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'outreach_locations' AND field = 'status'
  );
END $$;
