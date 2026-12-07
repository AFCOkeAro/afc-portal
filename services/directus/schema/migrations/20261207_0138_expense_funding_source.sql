-- 0138: expense funding source per spend.
--
-- Each spend records where the money came from: the parent church, the
-- youth group, or an individual. Default preserves the common case for
-- existing rows (parent church); the route validates against the same
-- three values the form offers.

ALTER TABLE event_expenses
  ADD COLUMN IF NOT EXISTS funding_source text NOT NULL DEFAULT 'parent_church';

ALTER TABLE event_expenses DROP CONSTRAINT IF EXISTS event_expenses_funding_source_check;
ALTER TABLE event_expenses ADD CONSTRAINT event_expenses_funding_source_check
  CHECK (funding_source IN ('parent_church', 'youth_group', 'individual'));

COMMENT ON COLUMN event_expenses.funding_source IS
  'Where the spend came from: parent church, youth group, or an individual.';

GRANT SELECT (funding_source) ON event_expenses TO directus_app;
GRANT INSERT (funding_source) ON event_expenses TO directus_app;
GRANT UPDATE (funding_source) ON event_expenses TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261207_0138 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_expenses' AND field = 'funding_source'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_expenses', 'funding_source', 'select-dropdown', '{"choices":[{"text":"Parent church","value":"parent_church"},{"text":"Youth group","value":"youth_group"},{"text":"Individual","value":"individual"}]}'::jsonb,
       false, false, 97, 'half',
       'Where the spend came from.');
  END IF;
END $$;
