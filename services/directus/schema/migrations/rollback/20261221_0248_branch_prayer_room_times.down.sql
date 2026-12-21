-- Rollback 0248: branch Prayer Room time slots.

ALTER TABLE branches DROP CONSTRAINT IF EXISTS branches_prayer_room_time_1_check;
ALTER TABLE branches DROP CONSTRAINT IF EXISTS branches_prayer_room_time_2_check;
ALTER TABLE branches
  DROP COLUMN IF EXISTS prayer_room_time_1,
  DROP COLUMN IF EXISTS prayer_room_time_2;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection = 'branches'
     AND field IN ('prayer_room_time_1', 'prayer_room_time_2');
END $$;
