-- 0142: linkable AVS coordinator + elementary superintendent on
-- conference_centres.
--
-- The Drive Conference register names both roles per centre, but the table
-- had no FK for either, so exact same-branch person matches stayed
-- text-only in `location`. These two nullable person FKs close that gap
-- (SET NULL: deleting a person must never destroy the centre row).
-- Backfill runs as data SQL after this lands, not here: person identity
-- needs human-confirmed matching, which does not belong in schema history.
--
-- Grants mirror the per-column 0013 posture for `leader` (scoped writes via
-- directus_app; Directus policies already cover `*` on this collection, so
-- no policy rows are needed). Idempotent: IF NOT EXISTS / ON CONFLICT DO
-- NOTHING throughout.
ALTER TABLE conference_centres
  ADD COLUMN IF NOT EXISTS avs_coordinator uuid REFERENCES people(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS elementary_superintendent uuid REFERENCES people(id) ON DELETE SET NULL;

COMMENT ON COLUMN conference_centres.avs_coordinator IS
  'Person holding the AVS Coordinator role for this centre (Drive Conference register).';
COMMENT ON COLUMN conference_centres.elementary_superintendent IS
  'Person holding the Elementary Superintendent role for this centre (Drive Conference register).';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
VALUES
  ('conference_centres', 'avs_coordinator'),
  ('conference_centres', 'elementary_superintendent')
ON CONFLICT DO NOTHING;
END $$;

GRANT SELECT (avs_coordinator), INSERT (avs_coordinator), UPDATE (avs_coordinator)
  ON conference_centres TO directus_app;
GRANT SELECT (elementary_superintendent), INSERT (elementary_superintendent), UPDATE (elementary_superintendent)
  ON conference_centres TO directus_app;
