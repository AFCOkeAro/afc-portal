-- 0082: per-event flyer template (AFC-1345).
--
-- The public confirmation page used to expose the flyer design and background
-- pickers to every registrant. The board directed that this becomes an admin
-- feature: staff choose the design/background and edit the text lines once per
-- event, and registrants only add their photo and name.
--
-- One nullable jsonb keeps the template on the event row, so the public
-- context route returns it with the rest of the public event facts and no new
-- join is needed. Null means "use the built-in defaults".
--
-- Directus field metadata is added only where the system schema exists; the
-- scratch database has no directus_fields and the guarded skip is loud.
-- events keeps table-level SELECT for directus_app; writes are column grants,
-- so the new column needs its own INSERT/UPDATE grant.

ALTER TABLE events ADD COLUMN IF NOT EXISTS flyer jsonb;

COMMENT ON COLUMN events.flyer IS
  'Admin-controlled flyer template (AFC-1345): design, backgroundUrl (data URL or https), headline/title/subtitle and footer lines. Null uses the built-in defaults.';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE
      'Skipping 0082 Directus field metadata: directus_fields not present (not a Directus database).';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'events' AND field = 'flyer'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'flyer', 'input-code',
       '{"language":"json"}'::jsonb, false, false, 40, 'full',
       'Per-event flyer template (AFC-1345). Null uses built-in defaults.');
  END IF;
END $$;

GRANT INSERT (flyer), UPDATE (flyer) ON events TO directus_app;
