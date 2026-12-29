-- Rollback for 0232: drop room leader and multi-type room list.
ALTER TABLE IF EXISTS event_rooms DROP CONSTRAINT IF EXISTS event_rooms_participant_categories_array;
ALTER TABLE IF EXISTS event_rooms DROP CONSTRAINT IF EXISTS event_rooms_leader_length;
ALTER TABLE IF EXISTS event_rooms
  DROP COLUMN IF EXISTS participant_categories,
  DROP COLUMN IF EXISTS leader;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'event_rooms' AND field IN ('leader', 'participant_categories');
  END IF;
END $$;
