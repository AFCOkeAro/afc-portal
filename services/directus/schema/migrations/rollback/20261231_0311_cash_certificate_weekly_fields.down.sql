-- Guarded rollback for 0311: remove the merged weekly fields from worksheets.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'finance_weekly_cash_certificates'
      AND field IN ('bank_amount', 'no_entry', 'notes');
  END IF;
END $$;

ALTER TABLE finance_weekly_cash_certificates
  DROP COLUMN IF EXISTS bank_amount,
  DROP COLUMN IF EXISTS no_entry,
  DROP COLUMN IF EXISTS notes;
