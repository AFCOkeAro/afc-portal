-- Reversing 0124 drops the sheet-match columns. Refuse while any claim
-- used them — a sheet import lineage must never vanish silently.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM worker_claims WHERE source = 'sheet' OR sheet_wid IS NOT NULL) THEN
    RAISE EXCEPTION 'Refusing to roll back 0124: % sheet-sourced claim(s) exist.', (SELECT count(*) FROM worker_claims WHERE source = 'sheet' OR sheet_wid IS NOT NULL);
  END IF;
  ALTER TABLE worker_claims DROP COLUMN IF EXISTS source;
  ALTER TABLE worker_claims DROP COLUMN IF EXISTS sheet_wid;
END
$$;
