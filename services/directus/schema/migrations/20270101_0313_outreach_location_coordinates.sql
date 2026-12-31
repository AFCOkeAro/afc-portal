-- 0313: coordinates for schools / outreach locations (Jan 2027).
--
-- Telegram field workers can capture a phone location while visiting a
-- school. Stores the same geo_lat/geo_lng shape as branches and Bible Study
-- Centres so map/pin code stays uniform. Idempotent.
-- Rollback: rollback/20270101_0313_outreach_location_coordinates.down.sql

ALTER TABLE outreach_locations
  ADD COLUMN IF NOT EXISTS geo_lat numeric,
  ADD COLUMN IF NOT EXISTS geo_lng numeric;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT (geo_lat, geo_lng),
          INSERT (geo_lat, geo_lng),
          UPDATE (geo_lat, geo_lng)
      ON outreach_locations TO directus_app;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'outreach_locations', v.field
  FROM (VALUES ('geo_lat'), ('geo_lng')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = 'outreach_locations' AND f.field = v.field
  );
END $$;
