-- 0283: configurable branch/zone/area bank accounts for monthly statement
-- "Bank accounts" section and bank transfer/expense records.
CREATE TABLE IF NOT EXISTS finance_bank_accounts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type     text NOT NULL CHECK (scope_type IN ('branch','zone','area')),
  scope_id       uuid NOT NULL,
  bank_name      text NOT NULL CHECK (char_length(btrim(bank_name)) BETWEEN 1 AND 160),
  account_name   text NOT NULL CHECK (char_length(btrim(account_name)) BETWEEN 1 AND 200),
  account_number text,
  sort_order     integer NOT NULL DEFAULT 0,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_bank_accounts_scope_idx
  ON finance_bank_accounts (scope_type, scope_id, sort_order, bank_name);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON finance_bank_accounts TO directus_app;
  END IF;
END $$;
REVOKE ALL ON finance_bank_accounts FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN RETURN; END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability) VALUES
    ('finance_bank_accounts', 'landmark', 'Branch/zone/area configured bank accounts (0283).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'finance_bank_accounts', v.field FROM (VALUES
      ('id'),('scope_type'),('scope_id'),('bank_name'),('account_name'),
      ('account_number'),('sort_order'),('active'),('created_at'),('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'finance_bank_accounts' AND f.field = v.field
    );
  END IF;
END $$;
