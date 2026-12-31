-- 0311: merged Weekly Remittances + Cash Certificate capture fields.
--
-- The Daily Cash Worksheet is the single capture surface for a week's
-- Tithes & Offering bank/cash and the weekly remittance note/no-entry flag.
-- Store the weekly fields on the worksheet as well so a saved worksheet keeps
-- its full state even before (or without) a weekly remittance row sync.
-- Idempotent. Rollback: rollback/20261231_0311_cash_certificate_weekly_fields.down.sql

ALTER TABLE finance_weekly_cash_certificates
  ADD COLUMN IF NOT EXISTS bank_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS no_entry boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notes text;

UPDATE finance_weekly_cash_certificates c
SET bank_amount = COALESCE(w.bank_amount, w.tithes_offerings, 0),
    no_entry = COALESCE(w.no_entry, false),
    notes = w.notes
FROM finance_weekly_remittances w
WHERE w.branch = c.branch
  AND to_char(w.period_month, 'YYYY-MM') = c.period_month
  AND w.week_no = c.week_no;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT, INSERT, UPDATE
      ON finance_weekly_cash_certificates TO directus_app;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'finance_weekly_cash_certificates', v.field
  FROM (VALUES ('bank_amount'), ('no_entry'), ('notes')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = 'finance_weekly_cash_certificates'
      AND f.field = v.field
  );
END $$;
