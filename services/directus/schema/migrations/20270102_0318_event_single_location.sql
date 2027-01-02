-- 0318: single-location events (batch 171).
--
-- An area-wide event such as a Christmas Concert or Youth Summit can be
-- held once at one venue rather than in every branch. The flag tells event
-- trackers not to report other branches as incomplete.
-- Idempotent. Rollback: rollback/20270102_0318_event_single_location.down.sql

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS single_location boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN events.single_location IS
  'Area-wide event held at one location; branch-by-branch completeness trackers skip other branches (0318).';

GRANT SELECT (single_location), INSERT (single_location), UPDATE (single_location)
  ON events TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'events', 'single_location'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'events' AND field = 'single_location'
  );
END $$;
