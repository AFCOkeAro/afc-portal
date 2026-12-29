-- 0165: departments placement check widened for hierarchy rollup.
--
-- departments_single_scope_check forced branch XOR zone (area free),
-- which blocks the Dec 2026 rollup denormalisation: a branch
-- department now carries its zone+area so zone/area lists include it
-- automatically. Replace with the weaker invariant that a department
-- is placed SOMEWHERE (branch, zone or area non-null). Idempotent.

DO $$
BEGIN
  IF to_regclass('public.departments') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE departments DROP CONSTRAINT IF EXISTS departments_single_scope_check;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'departments_placement_present_check'
  ) THEN
    ALTER TABLE departments
      ADD CONSTRAINT departments_placement_present_check
      CHECK (branch IS NOT NULL OR zone IS NOT NULL OR area IS NOT NULL);
  END IF;
END $$;
