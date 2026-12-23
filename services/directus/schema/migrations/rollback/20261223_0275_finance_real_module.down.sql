-- Rollback for 20261223_0275_finance_real_module.sql (batch 80).
-- Refuses while operational finance rows exist; legacy simplified tables stay
-- untouched so no production finance data is destroyed on rollback.

DO $$
DECLARE
  v_total integer := 0;
BEGIN
  IF to_regclass('public.finance_weekly_remittances') IS NOT NULL THEN
    SELECT count(*) INTO v_total FROM finance_weekly_remittances;
    IF v_total > 0 THEN
      RAISE EXCEPTION 'refusing to roll back finance module: % weekly remittance row(s) exist. Export them first.', v_total;
    END IF;
  END IF;
  IF to_regclass('public.finance_monthly_statements') IS NOT NULL THEN
    SELECT count(*) INTO v_total FROM finance_monthly_statements;
    IF v_total > 0 THEN
      RAISE EXCEPTION 'refusing to roll back finance module: % monthly statement row(s) exist. Export them first.', v_total;
    END IF;
  END IF;
  IF to_regclass('public.finance_budgets') IS NOT NULL THEN
    SELECT count(*) INTO v_total FROM finance_budgets;
    IF v_total > 0 THEN
      RAISE EXCEPTION 'refusing to roll back finance module: % budget row(s) exist. Export them first.', v_total;
    END IF;
  END IF;
  IF to_regclass('public.finance_accounts') IS NOT NULL THEN
    SELECT count(*) INTO v_total FROM finance_accounts;
    IF v_total > 158 THEN
      RAISE EXCEPTION 'refusing to roll back finance module: custom finance account rows exist (%).', v_total;
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS finance_budget_lines;
DROP TABLE IF EXISTS finance_budgets;
DROP TABLE IF EXISTS finance_monthly_statements;
DROP TABLE IF EXISTS finance_weekly_remittances;
DROP TABLE IF EXISTS finance_accounts;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection IN (
      'finance_accounts','finance_weekly_remittances','finance_monthly_statements',
      'finance_budgets','finance_budget_lines'
    );
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection IN (
      'finance_accounts','finance_weekly_remittances','finance_monthly_statements',
      'finance_budgets','finance_budget_lines'
    );
  END IF;
END $$;
