-- Rollback for 0313: remove school coordinates.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'outreach_locations'
      AND field IN ('geo_lat', 'geo_lng');
  END IF;
END $$;

ALTER TABLE outreach_locations
  DROP COLUMN IF EXISTS geo_lat,
  DROP COLUMN IF EXISTS geo_lng;
