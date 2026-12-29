-- Rollback for 20261223_0277_finance_allowances.sql (batch 84).
-- Refuses while allowance records exist so payroll-adjacent data is not lost.

DO $$
DECLARE
  v_total integer := 0;
BEGIN
  IF to_regclass('public.finance_allowances') IS NOT NULL THEN
    SELECT count(*) INTO v_total FROM finance_allowances;
    IF v_total > 0 THEN
      RAISE EXCEPTION 'refusing to roll back finance allowances: % allowance row(s) exist. Export them first.', v_total;
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS finance_allowances;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'finance_allowances';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'finance_allowances';
  END IF;
END $$;
