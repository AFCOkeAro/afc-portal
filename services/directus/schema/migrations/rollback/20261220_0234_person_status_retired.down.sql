-- Rollback 0234: re-home any retired people to archived, then restore the
-- pre-Retired lifecycle checks.
DO $$
BEGIN
  IF to_regclass('public.people') IS NULL THEN
    RETURN;
  END IF;
  UPDATE people SET status = 'archived' WHERE status = 'retired';
  ALTER TABLE people DROP CONSTRAINT IF EXISTS people_status_check;
  ALTER TABLE people
    ADD CONSTRAINT people_status_check
    CHECK (status = ANY (ARRAY['active', 'archived', 'deceased', 'left', 'unknown', 'disciplined']));
  ALTER TABLE people DROP CONSTRAINT IF EXISTS people_status_lifecycle_check;
  ALTER TABLE people
    ADD CONSTRAINT people_status_lifecycle_check
    CHECK (status = ANY (ARRAY['active', 'archived', 'deceased', 'left', 'unknown', 'disciplined']));
END $$;
