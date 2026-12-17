-- 0198: Youth Purse accounts and transactions (Dec 2026).
-- A separate youth finance record for area, zone and branch purses.

CREATE TABLE IF NOT EXISTS youth_purse_accounts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_level     text NOT NULL CHECK (scope_level IN ('area', 'zone', 'branch')),
  area            uuid REFERENCES areas(id) ON DELETE CASCADE,
  zone            uuid REFERENCES zones(id) ON DELETE CASCADE,
  branch          uuid REFERENCES branches(id) ON DELETE CASCADE,
  name            text,
  opening_balance numeric(14,2) NOT NULL DEFAULT 0,
  currency        text NOT NULL DEFAULT 'NGN',
  status          text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'archived')),
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT youth_purse_accounts_placement CHECK (
    (scope_level = 'area' AND area IS NOT NULL AND zone IS NULL AND branch IS NULL)
    OR (scope_level = 'zone' AND zone IS NOT NULL AND area IS NULL AND branch IS NULL)
    OR (scope_level = 'branch' AND branch IS NOT NULL AND area IS NULL AND zone IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS youth_purse_accounts_scope_uidx
  ON youth_purse_accounts (scope_level, (COALESCE(area, zone, branch)));

CREATE TABLE IF NOT EXISTS youth_purse_transactions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account      uuid NOT NULL REFERENCES youth_purse_accounts(id) ON DELETE CASCADE,
  entry_date   date NOT NULL,
  entry_type   text NOT NULL CHECK (entry_type IN ('inflow', 'outflow')),
  category     text NOT NULL DEFAULT 'other',
  description  text,
  amount       numeric(14,2) NOT NULL CHECK (amount > 0),
  reference    text,
  recorded_by  uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youth_purse_transactions_account_idx
  ON youth_purse_transactions (account, entry_date);
CREATE INDEX IF NOT EXISTS youth_purse_transactions_date_idx
  ON youth_purse_transactions (entry_date);

COMMENT ON TABLE youth_purse_accounts IS
  'Youth Purse accounts for area, zone and branch (0198), separate from church finance.';
COMMENT ON TABLE youth_purse_transactions IS
  'Inflow/outflow entries for Youth Purse accounts (0198).';

GRANT SELECT, INSERT, UPDATE, DELETE ON youth_purse_accounts, youth_purse_transactions TO directus_app;
REVOKE ALL ON youth_purse_accounts, youth_purse_transactions FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('youth_purse_accounts', 'wallet',
     'Youth Purse accounts for area/zone/branch (0198).', false, false, 'all'),
    ('youth_purse_transactions', 'arrow-left-right',
     'Youth Purse inflow and outflow entries (0198).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_purse_accounts','id'), ('youth_purse_accounts','scope_level'),
      ('youth_purse_accounts','area'), ('youth_purse_accounts','zone'),
      ('youth_purse_accounts','branch'), ('youth_purse_accounts','name'),
      ('youth_purse_accounts','opening_balance'), ('youth_purse_accounts','currency'),
      ('youth_purse_accounts','status'), ('youth_purse_accounts','created_by'),
      ('youth_purse_accounts','created_at'), ('youth_purse_accounts','updated_at'),
      ('youth_purse_transactions','id'), ('youth_purse_transactions','account'),
      ('youth_purse_transactions','entry_date'), ('youth_purse_transactions','entry_type'),
      ('youth_purse_transactions','category'), ('youth_purse_transactions','description'),
      ('youth_purse_transactions','amount'), ('youth_purse_transactions','reference'),
      ('youth_purse_transactions','recorded_by'), ('youth_purse_transactions','created_at'),
      ('youth_purse_transactions','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
