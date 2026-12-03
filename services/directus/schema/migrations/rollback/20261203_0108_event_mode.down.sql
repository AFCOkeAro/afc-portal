-- Rollback for 0108: remove the virtual-event fields.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'events' AND field IN ('event_mode', 'meeting_link');
  END IF;
END $$;

ALTER TABLE events DROP COLUMN IF EXISTS meeting_link;
ALTER TABLE events DROP COLUMN IF EXISTS event_mode;
