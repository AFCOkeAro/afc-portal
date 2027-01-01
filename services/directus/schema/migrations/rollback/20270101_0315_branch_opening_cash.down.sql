-- Guarded rollback for 0315: refuse while non-zero opening cash balances exist.
DO $$
BEGIN
  IF to_regclass('public.finance_branch_settings') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM finance_branch_settings
       WHERE opening_cash_balance <> 0
     ) THEN
    RAISE EXCEPTION 'refusing to roll back 0315: branch opening cash balances exist';
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'finance_branch_settings'
      AND field = 'opening_cash_balance';
  END IF;
END $$;
ALTER TABLE finance_branch_settings
  DROP COLUMN IF EXISTS opening_cash_balance;
