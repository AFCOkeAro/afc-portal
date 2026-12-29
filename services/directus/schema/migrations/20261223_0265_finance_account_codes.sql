-- 0265: shared finance account codes / chart of accounts (restructure Phase 2).
--
-- Global chart shared across branches: staff read codes and labels; area and
-- super admins create/update/delete through the portal route gate. Not branch
-- scoped. Seeds a starter chart that reports/budgets can reference.

CREATE TABLE IF NOT EXISTS finance_account_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE
                CHECK (char_length(btrim(code)) BETWEEN 2 AND 16
                       AND code = upper(btrim(code))
                       AND code ~ '^[A-Z][A-Z0-9-]+$'),
  name          text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  account_type  text NOT NULL CHECK (account_type IN ('income', 'expense', 'asset', 'liability', 'equity')),
  category      text,
  description   text,
  active        boolean NOT NULL DEFAULT true,
  sort          integer NOT NULL DEFAULT 0 CHECK (sort BETWEEN 0 AND 9999),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE finance_account_codes IS
  'Shared finance chart of accounts (0265): account code, name, income/expense/asset/liability/equity type, category, description, active/sort.';

CREATE INDEX IF NOT EXISTS finance_account_codes_type_idx
  ON finance_account_codes (account_type, active, sort, code);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT ON finance_account_codes TO directus_app;
    GRANT INSERT (code, name, account_type, category, description, active, sort)
      ON finance_account_codes TO directus_app;
    GRANT UPDATE (code, name, account_type, category, description, active, sort, updated_at)
      ON finance_account_codes TO directus_app;
    GRANT DELETE ON finance_account_codes TO directus_app;
  END IF;
END $$;

REVOKE ALL ON finance_account_codes FROM PUBLIC;

INSERT INTO finance_account_codes (code, name, account_type, category, description, sort) VALUES
  ('INC-001', 'Tithes & Offerings', 'income', 'Recurring income', 'Regular tithes and Sunday offerings', 10),
  ('INC-002', 'Donations & Special Gifts', 'income', 'Recurring income', 'Freewill donations and special gifts', 20),
  ('INC-003', 'Event Income', 'income', 'Programme income', 'Event registrations, donations and sales', 30),
  ('INC-004', 'Other Income', 'income', 'Other income', 'Income not covered by another code', 40),
  ('EXP-001', 'Ministry & Programmes', 'expense', 'Programme costs', 'Ministry, Sunday School and programme materials', 110),
  ('EXP-002', 'Events & Conventions', 'expense', 'Programme costs', 'Event, convention and camp expenses', 120),
  ('EXP-003', 'Transport & Travel', 'expense', 'Operations', 'Transport, fuel and travel costs', 130),
  ('EXP-004', 'Utilities & Facilities', 'expense', 'Operations', 'Power, water, rent and facility upkeep', 140),
  ('EXP-005', 'Administration & Office', 'expense', 'Operations', 'Stationery, printing and office costs', 150),
  ('EXP-006', 'Welfare & Benevolence', 'expense', 'Care', 'Welfare support and benevolence', 160),
  ('EXP-007', 'Missions & Outreach', 'expense', 'Outreach', 'Outreach, AVS and mission support', 170),
  ('AST-001', 'Cash & Bank', 'asset', 'Assets', 'Cash and bank balances', 210),
  ('LIA-001', 'Accounts Payable', 'liability', 'Liabilities', 'Amounts owed by the church', 220),
  ('EQ-001', 'General Fund', 'equity', 'Equity', 'General accumulated fund balance', 230)
ON CONFLICT (code) DO NOTHING;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('finance_account_codes', 'list-tree',
     'Shared finance chart of accounts (0265).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'finance_account_codes', v.field
    FROM (VALUES
      ('id'), ('code'), ('name'), ('account_type'), ('category'),
      ('description'), ('active'), ('sort'), ('created_at'), ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'finance_account_codes' AND f.field = v.field
    );
  END IF;
END $$;

-- Mirror expense_categories policy rows: staff read, area/super write.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions
    (policy, collection, action, permissions, fields)
  SELECT DISTINCT ON (p.policy, p.action)
    p.policy, 'finance_account_codes', p.action, p.permissions, p.fields
  FROM directus_permissions p
  WHERE p.collection = 'expense_categories'
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions d
      WHERE d.policy = p.policy
        AND d.collection = 'finance_account_codes'
        AND d.action = p.action
    )
  ORDER BY p.policy, p.action, p.id;
END $$;
