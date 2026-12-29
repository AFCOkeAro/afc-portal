-- 0177: event_collaborators.areas text[] -> jsonb.
--
-- Directus sends a JS array for a jsonb field, but a text[] field expects
-- a Postgres array literal; a portal insert of ["registration"] failed
-- with "malformed array literal: [\"registration\"]" (board Dec 2026:
-- adding an organiser always failed). Same fix as 0103 for
-- event_resources.allowed_roles: convert the column and keep the same
-- pairing rule in jsonb form. Idempotent: converts only from text[].

DO $$
DECLARE
  v_udt text;
BEGIN
  SELECT udt_name INTO v_udt
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'event_collaborators'
     AND column_name = 'areas';
  IF v_udt IS NULL THEN
    RETURN;
  END IF;

  IF v_udt = '_text' THEN
    ALTER TABLE event_collaborators
      DROP CONSTRAINT IF EXISTS event_collaborators_areas;
    ALTER TABLE event_collaborators
      ALTER COLUMN areas DROP DEFAULT;
    ALTER TABLE event_collaborators
      ALTER COLUMN areas TYPE jsonb USING to_jsonb(areas);
    ALTER TABLE event_collaborators
      ALTER COLUMN areas SET DEFAULT '[]'::jsonb;
  END IF;

  SELECT udt_name INTO v_udt
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'event_collaborators'
     AND column_name = 'areas';
  IF v_udt = 'jsonb' THEN
    ALTER TABLE event_collaborators
      DROP CONSTRAINT IF EXISTS event_collaborators_areas;
    ALTER TABLE event_collaborators
      ADD CONSTRAINT event_collaborators_areas
      CHECK (
        jsonb_typeof(areas) = 'array'
        AND areas <@ '["details","schedule","speakers","resources","budget","registration"]'::jsonb
      );
  END IF;
END $$;
