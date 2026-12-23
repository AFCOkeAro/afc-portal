-- rollback/20261223_0265_finance_account_codes.down.sql
-- Reversal for 20261223_0265_finance_account_codes.sql (restructure Phase 2).

DO $$
BEGIN
  IF to_regclass('public.finance_account_codes') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM finance_account_codes
       WHERE code NOT IN (
         'INC-001', 'INC-002', 'INC-003', 'INC-004',
         'EXP-001', 'EXP-002', 'EXP-003', 'EXP-004', 'EXP-005', 'EXP-006', 'EXP-007',
         'AST-001', 'LIA-001', 'EQ-001'
       )
     ) THEN
    RAISE EXCEPTION
      'refusing to roll back finance_account_codes: custom account codes still exist. Retire or remove them first.';
  END IF;
END $$;

DROP TABLE IF EXISTS finance_account_codes;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    DELETE FROM directus_permissions WHERE collection = 'finance_account_codes';
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'finance_account_codes';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'finance_account_codes';
  END IF;
END $$;
