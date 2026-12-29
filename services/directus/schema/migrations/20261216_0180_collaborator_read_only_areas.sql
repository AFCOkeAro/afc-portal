-- 0180: per-area read-only access for event organisers (Dec 2026).
--
-- event_collaborators.areas lists the tabs an organiser can open (read
-- access). read_only_areas is the subset of those tabs where they may
-- view only — the workspace hides write controls and the write routes
-- refuse those areas with organiser_area_read_only. Existing rows default
-- to [] (read + write, matching the previous behaviour). Idempotent.

ALTER TABLE event_collaborators
  ADD COLUMN IF NOT EXISTS read_only_areas jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF to_regclass('public.event_collaborators') IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_collaborators_read_only_areas_check'
  ) THEN
    ALTER TABLE event_collaborators
      ADD CONSTRAINT event_collaborators_read_only_areas_check
      CHECK (
        jsonb_typeof(read_only_areas) = 'array'
        AND read_only_areas <@ areas
      );
  END IF;
END $$;

GRANT SELECT (read_only_areas), INSERT (read_only_areas), UPDATE (read_only_areas)
  ON event_collaborators TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'event_collaborators', 'read_only_areas'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields
      WHERE collection = 'event_collaborators' AND field = 'read_only_areas'
    );
  END IF;
END $$;
