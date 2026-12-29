-- 0159: people.status lifecycle widening (active/archived/deceased/left/unknown/disciplined).
--
-- The People status filter needs the full board lifecycle vocabulary
-- (Dec 2026): deceased already exists; left, unknown and disciplined
-- were rejected by the AFC-468-era check (active/archived/deceased).
-- Widen the check; no row rewrites. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.people') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE people DROP CONSTRAINT IF EXISTS people_status_check;
  ALTER TABLE people
    ADD CONSTRAINT people_status_check
    CHECK (status = ANY (ARRAY['active', 'archived', 'deceased', 'left', 'unknown', 'disciplined']));
END $$;
