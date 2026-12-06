-- 0129: multiple tags per event registration.
--
-- A volunteer can also be a speaker: participant_category stays the single
-- primary tag (every filter, segment and report keeps working) and
-- extra_categories carries the rest. The check pins each element to the same
-- four values as the primary column; the primary value itself is filtered
-- out at write time (PATCH normalises) so the two never disagree.

ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS extra_categories text[] NOT NULL DEFAULT '{}';

ALTER TABLE event_registrations DROP CONSTRAINT IF EXISTS event_registrations_extra_categories_check;
ALTER TABLE event_registrations ADD CONSTRAINT event_registrations_extra_categories_check
  CHECK (
    extra_categories <@ ARRAY['participant', 'speaker', 'senior_friend', 'volunteer']
  );

COMMENT ON COLUMN event_registrations.extra_categories IS
  'AFC multi-tag: secondary participant tags beyond the primary participant_category (e.g. a volunteer who also speaks).';

CREATE INDEX IF NOT EXISTS event_registrations_extra_categories_idx
  ON event_registrations USING gin (extra_categories);

GRANT INSERT (extra_categories), UPDATE (extra_categories)
  ON event_registrations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261206_0129 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_registrations' AND field = 'extra_categories'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_registrations', 'extra_categories', 'tags', '{}'::jsonb,
       false, false, 96, 'half',
       'AFC multi-tag: secondary participant tags.');
  END IF;
END $$;
