-- Rollback for 20261223_0280_weekly_cash_bank.sql.

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'finance_weekly_remittances'
       AND field IN ('bank_amount', 'cash_amount');
  END IF;
END $$;

ALTER TABLE finance_weekly_remittances DROP COLUMN IF EXISTS bank_amount;
ALTER TABLE finance_weekly_remittances DROP COLUMN IF EXISTS cash_amount;
