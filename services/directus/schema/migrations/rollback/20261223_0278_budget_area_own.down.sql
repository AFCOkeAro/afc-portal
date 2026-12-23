-- Rollback for 20261223_0278_budget_area_own.sql.
-- Restores the branch-only scope; refuses while area budget rows exist.

DO $$
BEGIN
  IF to_regclass('public.finance_budgets') IS NOT NULL
     AND EXISTS (SELECT 1 FROM finance_budgets WHERE scope_type = 'area') THEN
    RAISE EXCEPTION 'refusing to roll back budget scope: area budget rows exist. Export them first.';
  END IF;
END $$;

ALTER TABLE finance_budgets
  DROP CONSTRAINT IF EXISTS finance_budgets_scope_type_check;
ALTER TABLE finance_budgets
  ADD CONSTRAINT finance_budgets_scope_type_check
  CHECK (scope_type = 'branch');
