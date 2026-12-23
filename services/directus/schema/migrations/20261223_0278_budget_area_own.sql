-- 0278: budgets are captured per branch and per area; zone remains a
-- consolidated sum of its branches (never a budget row).

DO $$
BEGIN
  IF to_regclass('public.finance_budgets') IS NOT NULL
     AND EXISTS (SELECT 1 FROM finance_budgets WHERE scope_type = 'zone') THEN
    RAISE EXCEPTION 'refusing to update budget scope: zone budget rows already exist. Remove/migrate them first.';
  END IF;
END $$;

ALTER TABLE finance_budgets
  DROP CONSTRAINT IF EXISTS finance_budgets_scope_type_check;
ALTER TABLE finance_budgets
  ADD CONSTRAINT finance_budgets_scope_type_check
  CHECK (scope_type IN ('branch', 'area'));
