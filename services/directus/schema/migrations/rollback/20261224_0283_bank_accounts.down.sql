DROP TABLE IF EXISTS finance_bank_accounts;
DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'finance_bank_accounts';
    IF to_regclass('public.directus_fields') IS NOT NULL THEN
      DELETE FROM directus_fields WHERE collection = 'finance_bank_accounts';
    END IF;
  END IF;
END $$;
