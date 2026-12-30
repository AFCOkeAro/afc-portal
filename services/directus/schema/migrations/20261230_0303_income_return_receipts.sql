-- 0303: receipt attachments for event income and departmental returns (Dec 2026).
--
-- Add an optional receipt (directus_files link) to money-in records so staff
-- and organisers can attach the same scan/photo evidence as expenses. The
-- upload still rides the existing finance upload route; this migration only
-- adds the nullable columns, conditional FKs, grants and metadata.
-- Idempotent. Rollback: rollback/20261230_0303_income_return_receipts.down.sql

ALTER TABLE event_income
  ADD COLUMN IF NOT EXISTS receipt uuid;
ALTER TABLE event_departmental_returns
  ADD COLUMN IF NOT EXISTS receipt uuid;

DO $$
BEGIN
  IF to_regclass('public.directus_files') IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'event_income_receipt_fkey'
  ) THEN
    ALTER TABLE event_income ADD CONSTRAINT event_income_receipt_fkey
      FOREIGN KEY (receipt) REFERENCES directus_files(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_departmental_returns_receipt_fkey'
  ) THEN
    ALTER TABLE event_departmental_returns
      ADD CONSTRAINT event_departmental_returns_receipt_fkey
      FOREIGN KEY (receipt) REFERENCES directus_files(id) ON DELETE SET NULL;
  END IF;
END $$;

COMMENT ON COLUMN event_income.receipt IS
  'Optional receipt file (directus_files id) for this income record (0303).';
COMMENT ON COLUMN event_departmental_returns.receipt IS
  'Optional receipt file (directus_files id) for this departmental return (0303).';

GRANT SELECT (receipt), INSERT (receipt), UPDATE (receipt)
  ON event_income TO directus_app;
GRANT SELECT (receipt), INSERT (receipt), UPDATE (receipt)
  ON event_departmental_returns TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, 'receipt'
  FROM (VALUES ('event_income'), ('event_departmental_returns')) AS v(collection)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = v.collection AND df.field = 'receipt'
  );
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
  SET fields = concat_ws(',', NULLIF(fields, ''), 'receipt')
  WHERE collection IN ('event_income', 'event_departmental_returns')
    AND fields IS NOT NULL
    AND fields <> ''
    AND fields <> '*'
    AND fields NOT LIKE '%receipt%';
END $$;
