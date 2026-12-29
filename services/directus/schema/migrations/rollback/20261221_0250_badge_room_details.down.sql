-- Rollback 0250: room details on badges.

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE (collection = 'event_print_jobs' AND field = 'room_name')
        OR (collection = 'event_print_templates' AND field = 'show_room');
  END IF;
END $$;

ALTER TABLE IF EXISTS event_print_jobs DROP COLUMN IF EXISTS room_name;
ALTER TABLE IF EXISTS event_print_templates DROP COLUMN IF EXISTS show_room;
