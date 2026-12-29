-- Rollback for 0098: remove accommodation inventory and the residential flag.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection IN ('event_rooms', 'event_room_allocations')
        OR (collection = 'events' AND field = 'is_residential');
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections
     WHERE collection IN ('event_rooms', 'event_room_allocations');
  END IF;
END $$;

REVOKE ALL ON event_room_allocations FROM directus_app;
REVOKE ALL ON event_rooms FROM directus_app;
DROP TABLE IF EXISTS event_room_allocations;
DROP TABLE IF EXISTS event_rooms;
ALTER TABLE events DROP COLUMN IF EXISTS is_residential;
