-- 0131: member-supplied profile review flag.
--
-- A completed membership form (public intake or signed-in member edit) is a
-- claimed profile: the submitted values overwrite the stored row. Every
-- overwrite is tagged here so the office verifies it against a physical
-- record before trusting it. Staff clears the flag on the person page (or
-- the dedicated PATCH fast path) after review; the verification task filed
-- alongside it is the work queue.

ALTER TABLE people ADD COLUMN IF NOT EXISTS profile_review_pending boolean NOT NULL DEFAULT false;
ALTER TABLE people ADD COLUMN IF NOT EXISTS profile_review_at timestamptz NULL;

COMMENT ON COLUMN people.profile_review_pending IS
  'Member-supplied values overwrote this row and await office verification. Set by the membership intake and member self-service routes; cleared by staff after review.';
COMMENT ON COLUMN people.profile_review_at IS
  'When the pending review flag was last raised.';

GRANT SELECT (profile_review_pending, profile_review_at) ON people TO directus_app;
GRANT INSERT (profile_review_pending, profile_review_at) ON people TO directus_app;
GRANT UPDATE (profile_review_pending, profile_review_at) ON people TO directus_app;

CREATE INDEX IF NOT EXISTS people_review_pending_idx
  ON people (profile_review_pending) WHERE profile_review_pending;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0131 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'profile_review_pending'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'profile_review_pending', 'boolean', '{}'::jsonb, false, false, 96, 'half',
       'Member-supplied overwrite awaiting office verification.');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'profile_review_at'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'profile_review_at', 'datetime', '{}'::jsonb, true, false, 97, 'half',
       'When the review flag was last raised.');
  END IF;
END $$;
