-- 0166: restore departments_single_scope_check (0165 correction).
--
-- 0165 replaced single-scope with placement-present to denormalise
-- zone onto branch rows, but the DB control suites (43/85/92) encode
-- the single-level placement invariant as board data-model. Rollup is
-- handled in the portal query layer instead (zone/area list filters
-- expand to their branches), so the constraint stands: branch XOR
-- zone, area free. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.departments') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE departments DROP CONSTRAINT IF EXISTS departments_placement_present_check;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'departments_single_scope_check'
  ) THEN
    ALTER TABLE departments
      ADD CONSTRAINT departments_single_scope_check
      CHECK (
        (CASE WHEN branch IS NOT NULL THEN 1 ELSE 0 END +
         CASE WHEN zone IS NOT NULL THEN 1 ELSE 0 END) <= 1
      );
  END IF;
END $$;
