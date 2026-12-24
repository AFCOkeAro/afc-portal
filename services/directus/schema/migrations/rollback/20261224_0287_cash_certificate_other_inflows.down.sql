-- Guarded rollback for 0287: refuse while any worksheet stores extra inflows.
DO $$
BEGIN
  IF to_regclass('public.finance_weekly_cash_certificates') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM finance_weekly_cash_certificates
       WHERE other_inflows IS NOT NULL AND other_inflows <> '[]'::jsonb
     ) THEN
    RAISE EXCEPTION 'refusing to roll back 0287: worksheet other_inflows records exist';
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'finance_weekly_cash_certificates'
      AND field = 'other_inflows';
  END IF;
END $$;
ALTER TABLE finance_weekly_cash_certificates
  DROP COLUMN IF EXISTS other_inflows;
