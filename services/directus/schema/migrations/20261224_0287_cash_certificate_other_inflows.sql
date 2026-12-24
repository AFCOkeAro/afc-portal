-- 0287: Daily Cash Worksheet other chart-of-account cash inflows.
-- The worksheet's Analysis of Other Contributions posts to 802008-BR Other
-- Contributions; this column stores additional income-account inflows
-- (account, bank/cash amounts, note) that the worksheet syncs into the
-- week's finance_inflows rows and weekly remittance.
ALTER TABLE finance_weekly_cash_certificates
  ADD COLUMN IF NOT EXISTS other_inflows jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'finance_weekly_cash_certificates', 'other_inflows'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields
      WHERE collection = 'finance_weekly_cash_certificates'
        AND field = 'other_inflows'
    );
  END IF;
END $$;
