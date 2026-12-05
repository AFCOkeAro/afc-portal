-- 0124: worker claims may match the Google Sheets register.
--
-- The master worker roster lives in a link-shared Sheet (read-only
-- integration, no credentials). A claim that matches a sheet row but no
-- portal person carries source='sheet' + the sheet WID; approval imports
-- the row into people, then proceeds exactly like a people match.
-- Re-running the match stays live (WID lookup), so no snapshot columns.

ALTER TABLE worker_claims ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'people'
  CHECK (source IN ('people', 'sheet'));
ALTER TABLE worker_claims ADD COLUMN IF NOT EXISTS sheet_wid text;

CREATE INDEX IF NOT EXISTS worker_claims_sheet_idx
  ON worker_claims (sheet_wid) WHERE sheet_wid IS NOT NULL;

GRANT SELECT (source, sheet_wid) ON worker_claims TO directus_app;
GRANT INSERT (source, sheet_wid) ON worker_claims TO directus_app;
GRANT UPDATE (source, sheet_wid) ON worker_claims TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0124 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'worker_claims' AND field = 'source'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('worker_claims', 'source', 'select-dropdown', '{"choices":[{"text":"Portal person","value":"people"},{"text":"Google Sheet","value":"sheet"}]}'::jsonb, true, false, 17, 'half',
       'Where the match came from.'),
      ('worker_claims', 'sheet_wid', 'input', '{}'::jsonb, true, false, 18, 'half',
       'Sheet row WID for sheet-sourced claims.');
  END IF;
END $$;
