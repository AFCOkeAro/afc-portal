-- 0234: add Retired to the people lifecycle status vocabulary.
--
-- The status dropdown already offers active/archived/deceased/left/unknown/
-- disciplined. Retired is a real church-member lifecycle state (often paired
-- with a retired worker office) and must satisfy the two status checks.
-- Idempotent; no row rewrites.

DO $$
BEGIN
  IF to_regclass('public.people') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE people DROP CONSTRAINT IF EXISTS people_status_check;
  ALTER TABLE people
    ADD CONSTRAINT people_status_check
    CHECK (status = ANY (ARRAY['active', 'retired', 'archived', 'deceased', 'left', 'unknown', 'disciplined']));
  ALTER TABLE people DROP CONSTRAINT IF EXISTS people_status_lifecycle_check;
  ALTER TABLE people
    ADD CONSTRAINT people_status_lifecycle_check
    CHECK (status = ANY (ARRAY['active', 'retired', 'archived', 'deceased', 'left', 'unknown', 'disciplined']));
END $$;
