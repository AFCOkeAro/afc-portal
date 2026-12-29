-- Guarded rollback for 0285. Refuses while any 2026 template data exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM finance_bank_statements)
    OR EXISTS (SELECT 1 FROM finance_weekly_budgets)
    OR EXISTS (SELECT 1 FROM finance_weekly_budget_requests)
    OR EXISTS (SELECT 1 FROM finance_weekly_cash_certificates)
    OR EXISTS (SELECT 1 FROM finance_requisition_links)
    OR EXISTS (SELECT 1 FROM finance_requisitions) THEN
    RAISE EXCEPTION 'refusing to roll back finance template tables: records exist';
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection IN (
      'finance_bank_statements','finance_weekly_budgets','finance_weekly_budget_requests',
      'finance_weekly_cash_certificates','finance_requisition_links','finance_requisitions'
    );
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection IN (
      'finance_bank_statements','finance_weekly_budgets','finance_weekly_budget_requests',
      'finance_weekly_cash_certificates','finance_requisition_links','finance_requisitions'
    );
  END IF;
END $$;
DROP TABLE IF EXISTS finance_requisitions;
DROP TABLE IF EXISTS finance_requisition_links;
DROP TABLE IF EXISTS finance_weekly_cash_certificates;
DROP TABLE IF EXISTS finance_weekly_budget_requests;
DROP TABLE IF EXISTS finance_weekly_budgets;
DROP TABLE IF EXISTS finance_bank_statements;
