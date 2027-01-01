-- 0315: branch opening cash balance for live cash positions (Jan 2027).
--
-- Opening cash is the branch cash on hand at the start of the live ledger.
-- computeAvailableFunds adds it to recorded cash receipts/expenses/transfers,
-- so expense/transfer validation and the Cash Certificate cash suggestion
-- begin from the branch's actual opening position instead of zero. Idempotent.
-- Rollback: rollback/20270101_0315_branch_opening_cash.down.sql

ALTER TABLE finance_branch_settings
  ADD COLUMN IF NOT EXISTS opening_cash_balance numeric(14,2) NOT NULL DEFAULT 0
    CHECK (opening_cash_balance >= 0);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT (opening_cash_balance),
          INSERT (opening_cash_balance),
          UPDATE (opening_cash_balance)
      ON finance_branch_settings TO directus_app;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'finance_branch_settings', 'opening_cash_balance'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = 'finance_branch_settings'
      AND f.field = 'opening_cash_balance'
  );
END $$;
