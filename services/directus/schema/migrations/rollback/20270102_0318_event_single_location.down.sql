-- rollback/20270102_0318_event_single_location.down.sql
-- Reversal for 20270102_0318_event_single_location.sql (batch 171).

ALTER TABLE events DROP COLUMN IF EXISTS single_location;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'events' AND field = 'single_location';
  END IF;
END $$;
