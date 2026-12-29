-- Reversing 0127 drops the HQ worker id column. Refuse while any person
-- carries one — the join key must not vanish silently.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM people WHERE hq_worker_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Refusing to roll back 0127: % people row(s) carry an HQ worker id.', (SELECT count(*) FROM people WHERE hq_worker_id IS NOT NULL);
  END IF;
  ALTER TABLE people DROP COLUMN IF EXISTS hq_worker_id;
END
$$;
