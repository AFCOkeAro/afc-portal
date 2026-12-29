-- 0281: Finance v2 — automatic monthly financial summaries from weekly
-- remittances, other cash inflows, branch/area expenses and bank/cash
-- transfers; branch intervention flag; late-week approval metadata; weekly
-- no-entry flag. Also seeds the branch transfer accounts from the Treasury
-- branch workbook and the workbook's 10% intervention rate on formula rows.

ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS no_entry boolean NOT NULL DEFAULT false;
ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS late_approval_required boolean NOT NULL DEFAULT false;
ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'not_required';
ALTER TABLE finance_weekly_remittances
  DROP CONSTRAINT IF EXISTS finance_weekly_remittances_approval_status_check;
ALTER TABLE finance_weekly_remittances
  ADD CONSTRAINT finance_weekly_remittances_approval_status_check
  CHECK (approval_status IN ('not_required','pending','approved','rejected'));
ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS late_reason text;
ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS approved_by uuid;
ALTER TABLE finance_weekly_remittances
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

CREATE TABLE IF NOT EXISTS finance_inflows (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type   text NOT NULL DEFAULT 'branch' CHECK (scope_type IN ('branch','area')),
  scope_id     uuid NOT NULL,
  period_month date NOT NULL CHECK (extract(day from period_month) = 1),
  entry_date   date,
  week_no      integer CHECK (week_no IS NULL OR week_no BETWEEN 1 AND 5),
  account      uuid NOT NULL REFERENCES finance_accounts(id) ON DELETE RESTRICT,
  bank_amount  numeric(14,2) NOT NULL DEFAULT 0 CHECK (bank_amount >= 0),
  cash_amount  numeric(14,2) NOT NULL DEFAULT 0 CHECK (cash_amount >= 0),
  note         text,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_inflows_scope_period_idx
  ON finance_inflows (scope_type, scope_id, period_month);

CREATE TABLE IF NOT EXISTS finance_expenses (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type   text NOT NULL DEFAULT 'branch' CHECK (scope_type IN ('branch','area')),
  scope_id     uuid NOT NULL,
  period_month date NOT NULL CHECK (extract(day from period_month) = 1),
  expense_date date NOT NULL,
  week_no      integer CHECK (week_no IS NULL OR week_no BETWEEN 1 AND 5),
  account      uuid NOT NULL REFERENCES finance_accounts(id) ON DELETE RESTRICT,
  bank_amount  numeric(14,2) NOT NULL DEFAULT 0 CHECK (bank_amount >= 0),
  cash_amount  numeric(14,2) NOT NULL DEFAULT 0 CHECK (cash_amount >= 0),
  payee        text,
  reference    text,
  bank         text,
  note         text,
  status       text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('draft','submitted','confirmed')),
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_expenses_scope_period_idx
  ON finance_expenses (scope_type, scope_id, period_month);
CREATE INDEX IF NOT EXISTS finance_expenses_account_idx
  ON finance_expenses (account, expense_date);

CREATE TABLE IF NOT EXISTS finance_transfers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type    text NOT NULL DEFAULT 'branch' CHECK (scope_type IN ('branch','area')),
  scope_id      uuid NOT NULL,
  period_month  date NOT NULL CHECK (extract(day from period_month) = 1),
  transfer_date date NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('bank_withdrawal','cash_lodgement')),
  amount        numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  reference     text,
  note          text,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_transfers_scope_period_idx
  ON finance_transfers (scope_type, scope_id, period_month);

CREATE TABLE IF NOT EXISTS finance_branch_settings (
  branch            uuid PRIMARY KEY REFERENCES branches(id) ON DELETE CASCADE,
  pays_intervention boolean NOT NULL DEFAULT false,
  updated_by        uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- Seed Olomowewe as the branch that pays intervention funds (branch workbook).
INSERT INTO finance_branch_settings (branch, pays_intervention)
SELECT b.id, true FROM branches b
WHERE lower(coalesce(b.code, '')) = 'olomowewe'
   OR lower(btrim(coalesce(b.name, ''))) = 'olomowewe'
ON CONFLICT (branch) DO NOTHING;

-- Branch transfer accounts shown by the branch workbook (section A).
INSERT INTO finance_accounts (sage_code, qb_code, name, section, scope_level, sort_order) VALUES
  ('630012-00', '1140207', 'Bank withdrawal', 'income', 'branch', 1023),
  ('620001-BR', '1140101', 'Cash Lodgements', 'income', 'branch', 1024)
ON CONFLICT (scope_level, (coalesce(sage_code, '')), (lower(name))) DO NOTHING;

-- Workbook intervention rate lives on the versioned formula row, never in code.
UPDATE weca_return_formulas
   SET rules = jsonb_set(rules, '{intervention_rate}', '0.1'::jsonb, true)
 WHERE NOT (rules ? 'intervention_rate');

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON finance_inflows, finance_expenses, finance_transfers, finance_branch_settings TO directus_app;
  END IF;
END $$;
REVOKE ALL ON finance_inflows, finance_expenses, finance_transfers, finance_branch_settings FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability) VALUES
    ('finance_inflows', 'arrow-down-left', 'Other cash inflows by chart code (0281).', false, false, 'all'),
    ('finance_expenses', 'receipt', 'Branch/area expenses by chart code (0281).', false, false, 'all'),
    ('finance_transfers', 'arrow-right-left', 'Bank withdrawals and cash lodgements (0281).', false, false, 'all'),
    ('finance_branch_settings', 'settings-2', 'Branch finance settings such as intervention fund payer (0281).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field FROM (VALUES
      ('finance_weekly_remittances','no_entry'),('finance_weekly_remittances','late_approval_required'),('finance_weekly_remittances','approval_status'),('finance_weekly_remittances','late_reason'),('finance_weekly_remittances','approved_by'),('finance_weekly_remittances','approved_at'),
      ('finance_inflows','id'),('finance_inflows','scope_type'),('finance_inflows','scope_id'),('finance_inflows','period_month'),('finance_inflows','entry_date'),('finance_inflows','week_no'),('finance_inflows','account'),('finance_inflows','bank_amount'),('finance_inflows','cash_amount'),('finance_inflows','note'),('finance_inflows','created_by'),('finance_inflows','created_at'),('finance_inflows','updated_at'),
      ('finance_expenses','id'),('finance_expenses','scope_type'),('finance_expenses','scope_id'),('finance_expenses','period_month'),('finance_expenses','expense_date'),('finance_expenses','week_no'),('finance_expenses','account'),('finance_expenses','bank_amount'),('finance_expenses','cash_amount'),('finance_expenses','payee'),('finance_expenses','reference'),('finance_expenses','bank'),('finance_expenses','note'),('finance_expenses','status'),('finance_expenses','created_by'),('finance_expenses','created_at'),('finance_expenses','updated_at'),
      ('finance_transfers','id'),('finance_transfers','scope_type'),('finance_transfers','scope_id'),('finance_transfers','period_month'),('finance_transfers','transfer_date'),('finance_transfers','kind'),('finance_transfers','amount'),('finance_transfers','reference'),('finance_transfers','note'),('finance_transfers','created_by'),('finance_transfers','created_at'),('finance_transfers','updated_at'),
      ('finance_branch_settings','branch'),('finance_branch_settings','pays_intervention'),('finance_branch_settings','updated_by'),('finance_branch_settings','created_at'),('finance_branch_settings','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
