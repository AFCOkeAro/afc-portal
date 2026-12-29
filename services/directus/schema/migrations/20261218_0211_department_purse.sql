-- 0211: Group & Department purse accounts and transactions (Dec 2026).
-- A separate purse per department/group (departments table, including
-- department_type = 'group'), mirroring Youth Purse with linked-person
-- approval and Secretary/Admin disbursement.

CREATE TABLE IF NOT EXISTS department_purse_accounts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department      uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name            text,
  opening_balance numeric(14,2) NOT NULL DEFAULT 0,
  currency        text NOT NULL DEFAULT 'NGN',
  status          text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'archived')),
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT department_purse_accounts_department_uidx UNIQUE (department)
);
CREATE INDEX IF NOT EXISTS department_purse_accounts_department_idx
  ON department_purse_accounts (department);

CREATE TABLE IF NOT EXISTS department_purse_transactions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account         uuid NOT NULL REFERENCES department_purse_accounts(id) ON DELETE CASCADE,
  entry_date      date NOT NULL,
  entry_type      text NOT NULL CHECK (entry_type IN ('inflow', 'outflow')),
  category        text NOT NULL DEFAULT 'other',
  description     text,
  amount          numeric(14,2) NOT NULL CHECK (amount > 0),
  reference       text,
  receipt_file    uuid,
  receipt_name    text,
  recorded_by     uuid,
  approval_status text NOT NULL DEFAULT 'pending'
                    CHECK (approval_status IN ('pending', 'approved', 'disbursed', 'rejected')),
  approver_person uuid REFERENCES people(id) ON DELETE SET NULL,
  approved_by     uuid REFERENCES people(id) ON DELETE SET NULL,
  approved_by_name text,
  approved_at     timestamptz,
  disbursed_by    uuid REFERENCES people(id) ON DELETE SET NULL,
  disbursed_by_name text,
  disbursed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS department_purse_transactions_account_idx
  ON department_purse_transactions (account, entry_date);
CREATE INDEX IF NOT EXISTS department_purse_transactions_date_idx
  ON department_purse_transactions (entry_date);
CREATE INDEX IF NOT EXISTS department_purse_transactions_approver_idx
  ON department_purse_transactions (approver_person);

COMMENT ON TABLE department_purse_accounts IS
  'Group & Department purse accounts (0211) — one purse per department/group.';
COMMENT ON TABLE department_purse_transactions IS
  'Inflow/outflow entries for Group & Department purse accounts (0211).';

GRANT SELECT, INSERT, UPDATE, DELETE ON department_purse_accounts, department_purse_transactions TO directus_app;
REVOKE ALL ON department_purse_accounts, department_purse_transactions FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('department_purse_accounts', 'wallet',
     'Group & Department purse accounts (0211).', false, false, 'all'),
    ('department_purse_transactions', 'arrow-left-right',
     'Group & Department purse inflow and outflow entries (0211).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('department_purse_accounts','id'), ('department_purse_accounts','department'),
      ('department_purse_accounts','name'), ('department_purse_accounts','opening_balance'),
      ('department_purse_accounts','currency'), ('department_purse_accounts','status'),
      ('department_purse_accounts','created_by'), ('department_purse_accounts','created_at'),
      ('department_purse_accounts','updated_at'),
      ('department_purse_transactions','id'), ('department_purse_transactions','account'),
      ('department_purse_transactions','entry_date'), ('department_purse_transactions','entry_type'),
      ('department_purse_transactions','category'), ('department_purse_transactions','description'),
      ('department_purse_transactions','amount'), ('department_purse_transactions','reference'),
      ('department_purse_transactions','receipt_file'), ('department_purse_transactions','receipt_name'),
      ('department_purse_transactions','recorded_by'),
      ('department_purse_transactions','approval_status'),
      ('department_purse_transactions','approver_person'),
      ('department_purse_transactions','approved_by'),
      ('department_purse_transactions','approved_by_name'),
      ('department_purse_transactions','approved_at'),
      ('department_purse_transactions','disbursed_by'),
      ('department_purse_transactions','disbursed_by_name'),
      ('department_purse_transactions','disbursed_at'),
      ('department_purse_transactions','created_at'),
      ('department_purse_transactions','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
