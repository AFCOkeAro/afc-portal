-- 0125: HQ worker id on people (sheet WID join key).
--
-- The sheet's WID column is the headquarters portal's worker id, reserved
-- for the future HQ integration. It lands here on sheet-sourced claim
-- approvals so the join key survives the claim row. Null for everyone else;
-- uniqueness keeps the future join honest (a collision fails loudly at
-- approval instead of silently linking the wrong record).

ALTER TABLE people ADD COLUMN IF NOT EXISTS hq_worker_id text UNIQUE;

COMMENT ON COLUMN people.hq_worker_id IS
  'HQ portal worker id (worker register WID). Set on sheet-sourced claim approval; reserved for the future HQ integration.';

GRANT SELECT (hq_worker_id) ON people TO directus_app;
GRANT INSERT (hq_worker_id) ON people TO directus_app;
GRANT UPDATE (hq_worker_id) ON people TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0125 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'hq_worker_id'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'hq_worker_id', 'input', '{}'::jsonb, true, true, 95, 'half',
       'HQ portal worker id (sheet WID); reserved for the future HQ integration.');
  END IF;
END $$;
