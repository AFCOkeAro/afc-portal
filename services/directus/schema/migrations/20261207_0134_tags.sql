-- 0134: governed tag vocabulary (Tag Manager).
--
-- people.tags (0132) is free text; this registry names the governed
-- vocabulary Tag Manager curates. Names are stored normalized (lowercase,
-- trimmed) with a UNIQUE constraint so "Usher" and "usher" cannot fork.
-- Backfills one row per tag already in use so the manager opens complete.
-- Departments auto-register their name here on creation (app layer).

CREATE TABLE IF NOT EXISTS tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tags_name_not_blank CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  CONSTRAINT tags_name_lowercase CHECK (name = lower(btrim(name)))
);

CREATE UNIQUE INDEX IF NOT EXISTS tags_name_unique
  ON tags (name);

INSERT INTO tags (name)
SELECT DISTINCT lower(btrim(tag))
  FROM people, unnest(COALESCE(tags, '{}')) AS tag
 WHERE tag IS NOT NULL AND btrim(tag) <> ''
ON CONFLICT (name) DO NOTHING;

COMMENT ON TABLE tags IS
  'AFC Tag Manager vocabulary: governed tag names (departments auto-register here on creation). people.tags rows carry the assignments.';

GRANT SELECT, INSERT, UPDATE, DELETE ON tags TO directus_app;
