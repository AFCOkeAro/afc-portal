-- Rollback for 20261223_0276_branch_only_budgets.sql (batch 83).
-- Restores the original branch/zone/area budget scope check.

ALTER TABLE finance_budgets
  DROP CONSTRAINT IF EXISTS finance_budgets_scope_type_check;
ALTER TABLE finance_budgets
  ADD CONSTRAINT finance_budgets_scope_type_check
  CHECK (scope_type IN ('branch', 'zone', 'area'));
