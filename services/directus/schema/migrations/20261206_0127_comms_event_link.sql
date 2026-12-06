-- 0127: link communication log rows to their event.
--
-- The comms history UI needs per-event delivery stats (sent per channel and
-- status on the event dashboard), but communications rows carry no event.
-- Adds a nullable event column: historical rows stay NULL (unknown), all
-- new logged sends stamp it. No backfill is possible — past sends did not
-- record which event they belonged to.

ALTER TABLE communications
  ADD COLUMN IF NOT EXISTS event uuid;

COMMENT ON COLUMN communications.event IS
  'AFC comms history: event the message was sent for (dashboard + history filters). NULL for pre-linking sends.';

GRANT INSERT (event)
  ON communications TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261206_0127 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'communications' AND field = 'event'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('communications', 'event', 'uuid', '{}'::jsonb,
       true, false, 95, 'half',
       'AFC comms history: event the message was sent for.');
  END IF;
END $$;
