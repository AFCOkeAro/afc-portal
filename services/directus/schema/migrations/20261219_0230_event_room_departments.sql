-- 0230: let an event room be shared by several departments (Dec 2026).
--
-- The original 0098 inventory carried one optional department uuid. Owner
-- direction: several departments may share the same event room, so the
-- authoritative list is department_ids (jsonb array of department uuids).
-- The legacy single department column stays for compatibility and is synced
-- to the first selected department by the portal API.
ALTER TABLE event_rooms
  ADD COLUMN IF NOT EXISTS department_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN event_rooms.department_ids IS
  'AFC-1476: department uuids sharing this event room (jsonb array).';

-- Backfill rooms created under the single-department model.
UPDATE event_rooms
   SET department_ids = jsonb_build_array(department::text)
 WHERE department IS NOT NULL
   AND jsonb_typeof(department_ids) = 'array'
   AND jsonb_array_length(department_ids) = 0;

ALTER TABLE event_rooms
  DROP CONSTRAINT IF EXISTS event_rooms_department_ids_array;
ALTER TABLE event_rooms
  ADD CONSTRAINT event_rooms_department_ids_array
  CHECK (jsonb_typeof(department_ids) = 'array');

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'directus_fields'
          AND column_name = 'interface'
     ) THEN
    RAISE NOTICE 'Skipping 20261219_0230 Directus metadata: Directus tables not present.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_rooms' AND field = 'department_ids'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_rooms', 'department_ids', 'json', '{}'::jsonb, false, false, 15,
       'full', 'Departments sharing this room (one or more department ids).');
  END IF;
END $$;
