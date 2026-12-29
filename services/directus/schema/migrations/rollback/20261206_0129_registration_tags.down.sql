-- Rollback for 0129: drop the secondary registration tags.
--
-- Dropping the column loses the extra tags (the primary category is
-- untouched). Re-running 0129 restores an empty tag set.

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'event_registrations' AND field = 'extra_categories';
  END IF;
END $$;

ALTER TABLE event_registrations DROP COLUMN IF EXISTS extra_categories;
