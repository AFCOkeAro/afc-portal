-- Rollback for 0086. The column is new data storage; dropping it is the
-- reversal. Existing categories are not derivable from any other column.
DROP INDEX IF EXISTS event_registrations_participant_category_idx;
ALTER TABLE event_registrations DROP COLUMN IF EXISTS participant_category;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE
      'Skipping 0086 Directus field metadata removal: directus_fields not present.';
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection = 'event_registrations'
     AND field = 'participant_category';
END $$;
