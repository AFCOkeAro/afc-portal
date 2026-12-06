-- 0132: free tags on people (multi-select bulk tagging).
--
-- The people list grows a multi-select bulk bar (create household, tag,
-- archive). Tags are staff-typed free text on the person row itself —
-- unlike event registrations (0129), there is no fixed category set to
-- pin against. Normalisation (lowercase, trim, dedupe, caps) lives in
-- shared code so every writer agrees; the column just stores the set.

ALTER TABLE people ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN people.tags IS
  'Staff-typed free tags for bulk triage (multi-select). Lowercase, deduped, capped in shared code; no fixed vocabulary.';

CREATE INDEX IF NOT EXISTS people_tags_idx
  ON people USING gin (tags);

GRANT SELECT (tags), INSERT (tags), UPDATE (tags) ON people TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0132 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'tags'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'tags', 'tags', '{}'::jsonb, false, false, 98, 'half',
       'Staff free tags for bulk triage.');
  END IF;
END $$;
