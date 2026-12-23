-- Rollback 0260: drop event-finance transaction_by_name fields.
-- Additive permission rows stay: they match the role matrix and are safe
-- whether or not this column exists.

DO $$
BEGIN
  IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'event_expenses'
         AND column_name = 'transaction_by_name'
     )
     AND EXISTS (SELECT 1 FROM event_expenses WHERE transaction_by_name IS NOT NULL) THEN
    RAISE EXCEPTION
      'refusing to roll back finance actor names while expense transaction_by_name values exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'event_income'
         AND column_name = 'transaction_by_name'
     )
     AND EXISTS (SELECT 1 FROM event_income WHERE transaction_by_name IS NOT NULL) THEN
    RAISE EXCEPTION
      'refusing to roll back finance actor names while income transaction_by_name values exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'event_settlements'
         AND column_name = 'transaction_by_name'
     )
     AND EXISTS (SELECT 1 FROM event_settlements WHERE transaction_by_name IS NOT NULL) THEN
    RAISE EXCEPTION
      'refusing to roll back finance actor names while settlement transaction_by_name values exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'event_fund_allocations'
         AND column_name = 'transaction_by_name'
     )
     AND EXISTS (SELECT 1 FROM event_fund_allocations WHERE transaction_by_name IS NOT NULL) THEN
    RAISE EXCEPTION
      'refusing to roll back finance actor names while allocation transaction_by_name values exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = replace(fields, ',transaction_by_name', '')
     WHERE collection IN (
             'event_expenses', 'event_income', 'event_settlements',
             'event_fund_allocations'
           )
       AND fields LIKE '%transaction_by_name%';
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE field = 'transaction_by_name'
       AND collection IN (
         'event_expenses', 'event_income', 'event_settlements',
         'event_fund_allocations'
       );
  END IF;
END $$;

ALTER TABLE IF EXISTS event_expenses DROP COLUMN IF EXISTS transaction_by_name;
ALTER TABLE IF EXISTS event_income DROP COLUMN IF EXISTS transaction_by_name;
ALTER TABLE IF EXISTS event_settlements DROP COLUMN IF EXISTS transaction_by_name;
ALTER TABLE IF EXISTS event_fund_allocations DROP COLUMN IF EXISTS transaction_by_name;
