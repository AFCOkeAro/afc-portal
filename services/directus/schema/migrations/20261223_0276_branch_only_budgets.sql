-- 0276: budgets are captured per branch only (batch 83).
-- Zone and area budget views are computed by summing the branch budgets under
-- them; no zone/area budget rows are allowed.

DO $$
BEGIN
  IF to_regclass('public.finance_budgets') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM finance_budgets WHERE scope_type <> 'branch'
     ) THEN
    RAISE EXCEPTION 'refusing to make budgets branch-only: zone/area budget rows already exist. Migrate them to branches first.';
  END IF;
END $$;

ALTER TABLE finance_budgets
  DROP CONSTRAINT IF EXISTS finance_budgets_scope_type_check;
ALTER TABLE finance_budgets
  ADD CONSTRAINT finance_budgets_scope_type_check
  CHECK (scope_type = 'branch');
