-- 0280: weekly remittance captures cash and bank separately per week; their
-- sum is the week's total and 4-5 weeks form the monthly income.

ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS bank_amount numeric(14,2) NOT NULL DEFAULT 0
    CHECK (bank_amount >= 0);
ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS cash_amount numeric(14,2) NOT NULL DEFAULT 0
    CHECK (cash_amount >= 0);

UPDATE finance_weekly_remittances
   SET bank_amount = tithes_offerings, cash_amount = 0
 WHERE bank_amount = 0 AND cash_amount = 0 AND tithes_offerings > 0;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'finance_weekly_remittances', v.field
    FROM (VALUES ('bank_amount'), ('cash_amount')) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'finance_weekly_remittances' AND f.field = v.field
    );
  END IF;
END $$;
