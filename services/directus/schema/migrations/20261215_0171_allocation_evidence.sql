-- 0171: allocations drop source, gain evidence attachment.
--
-- Board Dec 2026: released funds (0170) do not need a source — the
-- release itself is the record, and the income ledger already tracks
-- where money was received. Remove source/source_other_label from
-- event_fund_allocations and add attachment_id (evidence: transfer
-- receipt/screenshot) mirroring event_expenses.receipt (0044): FK to
-- directus_files only where that table exists, SET NULL so a file
-- purge never destroys the financial fact. Idempotent.

DO $$
BEGIN
  -- Scratch DBs have no directus_files yet: add the column plain there
  -- (the FK only exists where Directus files do), so the GRANT below
  -- and the routes work in both worlds.
  IF to_regclass('public.event_fund_allocations') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_name = 'event_fund_allocations' AND column_name = 'attachment_id'
     ) THEN
    IF to_regclass('public.directus_files') IS NOT NULL THEN
      ALTER TABLE event_fund_allocations
        ADD COLUMN attachment_id uuid
          REFERENCES directus_files(id) ON DELETE SET NULL;
    ELSE
      ALTER TABLE event_fund_allocations ADD COLUMN attachment_id uuid;
    END IF;
  END IF;
END $$;

ALTER TABLE event_fund_allocations
  DROP CONSTRAINT IF EXISTS event_fund_allocations_other_label;
ALTER TABLE event_fund_allocations DROP COLUMN IF EXISTS source_other_label;
ALTER TABLE event_fund_allocations DROP COLUMN IF EXISTS source;

COMMENT ON COLUMN event_fund_allocations.attachment_id IS
  'Evidence of the release (transfer receipt/screenshot) in directus_files; streamed via the allocation attachment route.';

GRANT SELECT (attachment_id), INSERT (attachment_id), UPDATE (attachment_id)
  ON event_fund_allocations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection = 'event_fund_allocations'
     AND field IN ('source', 'source_other_label');
  INSERT INTO directus_fields (collection, field)
  VALUES ('event_fund_allocations', 'attachment_id')
  ON CONFLICT DO NOTHING;
END $$;
