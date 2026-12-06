-- Rollback for 0127: remove the event link column from the comms header.
-- Logged rows keep their delivery data; only the event attribution is
-- dropped (it can be re-stamped by re-running 0127 for future sends; past
-- rows were linked at write time and cannot be recovered after this drop).

ALTER TABLE communications DROP COLUMN IF EXISTS event;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'communications' AND field = 'event';
  END IF;
END $$;
