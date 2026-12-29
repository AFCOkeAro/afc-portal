-- Rollback for 0230: drop the multi-department room list. The legacy
-- department column is left in place; for rows that only carry the list the
-- first id is copied back to the legacy column first.
UPDATE event_rooms
   SET department = NULLIF(department_ids->>0, '')::uuid
 WHERE department IS NULL
   AND jsonb_typeof(department_ids) = 'array'
   AND jsonb_array_length(department_ids) > 0;

ALTER TABLE IF EXISTS event_rooms
  DROP CONSTRAINT IF EXISTS event_rooms_department_ids_array;
ALTER TABLE IF EXISTS event_rooms
  DROP COLUMN IF EXISTS department_ids;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'directus_fields'
          AND column_name = 'field'
     ) THEN
    DELETE FROM directus_fields
     WHERE collection = 'event_rooms' AND field = 'department_ids';
  END IF;
END $$;
