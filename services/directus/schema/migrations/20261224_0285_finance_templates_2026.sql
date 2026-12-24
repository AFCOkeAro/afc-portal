-- 0285: Approved 2026 finance templates — bank reconciliation, weekly
-- expense budgets + requests, weekly cash certificate and branch funds
-- requisition links/requests.

CREATE TABLE IF NOT EXISTS finance_bank_statements (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type                  text NOT NULL DEFAULT 'branch' CHECK (scope_type IN ('branch','zone','area')),
  scope_id                    uuid NOT NULL,
  bank_account                uuid NOT NULL REFERENCES finance_bank_accounts(id) ON DELETE CASCADE,
  period_month                text NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  opening_balance             numeric(14,2) NOT NULL DEFAULT 0,
  transaction_from            date,
  transaction_to              date,
  remittance_paid_next_month  numeric(14,2),
  source                      text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','csv','excel')),
  status                      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed')),
  lines                       jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by                  uuid,
  updated_by                  uuid,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_account, period_month)
);
CREATE INDEX IF NOT EXISTS finance_bank_statements_scope_month_idx
  ON finance_bank_statements (scope_type, scope_id, period_month);

CREATE TABLE IF NOT EXISTS finance_weekly_budgets (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch         uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  period_month   text NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  allocations    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by     uuid,
  updated_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch, period_month)
);

CREATE TABLE IF NOT EXISTS finance_weekly_budget_requests (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch                   uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  period_month             text NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  week_no                  integer NOT NULL CHECK (week_no BETWEEN 1 AND 5),
  sunday_date              date,
  head                     text NOT NULL,
  account                  uuid REFERENCES finance_accounts(id) ON DELETE SET NULL,
  details                  text,
  requested_amount         numeric(14,2) NOT NULL DEFAULT 0 CHECK (requested_amount >= 0),
  approved_amount          numeric(14,2) NOT NULL DEFAULT 0 CHECK (approved_amount >= 0),
  payee                    text,
  over_budget              boolean NOT NULL DEFAULT false,
  status                   text NOT NULL DEFAULT 'pending_pastor'
    CHECK (status IN ('pending_pastor','pending_zonal','approved','rejected')),
  prepared_by              uuid,
  prepared_by_name         text,
  prepared_at              timestamptz,
  branch_pastor_by         uuid,
  branch_pastor_name       text,
  branch_pastor_at         timestamptz,
  witness_by               uuid,
  witness_name             text,
  witness_at               timestamptz,
  zonal_approver_role      text CHECK (zonal_approver_role IN ('zonal_pastor','zone_treasurer')),
  zonal_approved_by        uuid,
  zonal_approved_name      text,
  zonal_approved_at        timestamptz,
  reject_reason            text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_weekly_budget_requests_scope_idx
  ON finance_weekly_budget_requests (branch, period_month, week_no, status);

CREATE TABLE IF NOT EXISTS finance_weekly_cash_certificates (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch               uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  period_month         text NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  week_no              integer NOT NULL CHECK (week_no BETWEEN 1 AND 5),
  service_date         date,
  denomination_counts  jsonb NOT NULL DEFAULT '{}'::jsonb,
  other_contributions  jsonb NOT NULL DEFAULT '{}'::jsonb,
  cash_before_bank     numeric(14,2) NOT NULL DEFAULT 0,
  bank_balance         numeric(14,2) NOT NULL DEFAULT 0,
  total_cash           numeric(14,2) NOT NULL DEFAULT 0,
  prepared_by_name     text,
  treasurer_name       text,
  witness_name         text,
  created_by           uuid,
  updated_by           uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch, period_month, week_no)
);

CREATE TABLE IF NOT EXISTS finance_requisition_links (
  branch         uuid PRIMARY KEY REFERENCES branches(id) ON DELETE CASCADE,
  token          text NOT NULL UNIQUE,
  passcode_hash  text NOT NULL,
  updated_by     uuid,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS finance_requisitions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch                uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  requester_name        text NOT NULL,
  requester_phone       text,
  requester_email       text,
  department            text,
  purpose               text,
  items                 jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_amount          numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  account_name          text NOT NULL,
  account_number        text NOT NULL,
  bank_name             text NOT NULL,
  status                text NOT NULL DEFAULT 'pending_pastor'
    CHECK (status IN ('pending_pastor','approved','rejected','included_in_budget','paid','archived')),
  approval_note         text,
  approved_by           uuid,
  approved_by_name      text,
  approved_at           timestamptz,
  rejected_reason       text,
  included_in_weekly_budget boolean NOT NULL DEFAULT false,
  included_at           timestamptz,
  included_by           uuid,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_requisitions_branch_status_idx
  ON finance_requisitions (branch, status, created_at DESC);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      finance_bank_statements,
      finance_weekly_budgets,
      finance_weekly_budget_requests,
      finance_weekly_cash_certificates,
      finance_requisition_links,
      finance_requisitions
    TO directus_app;
  END IF;
END $$;
REVOKE ALL ON
  finance_bank_statements,
  finance_weekly_budgets,
  finance_weekly_budget_requests,
  finance_weekly_cash_certificates,
  finance_requisition_links,
  finance_requisitions
FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN RETURN; END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability) VALUES
    ('finance_bank_statements', 'landmark', 'Bank statement entries and reconciliation per bank account/month (0285).', false, false, 'all'),
    ('finance_weekly_budgets', 'target', 'Monthly opening allocations for weekly expense budgets (0285).', false, false, 'all'),
    ('finance_weekly_budget_requests', 'clipboard-check', 'Weekly expense committee requests and approvals (0285).', false, false, 'all'),
    ('finance_weekly_cash_certificates', 'banknote', 'Weekly daily cash worksheets (0285).', false, false, 'all'),
    ('finance_requisition_links', 'link', 'Unique per-branch requisition links and passcodes (0285).', false, false, 'all'),
    ('finance_requisitions', 'file-check', 'Branch purchase/funds requisitions (0285).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field FROM (VALUES
      ('finance_bank_statements','id'),('finance_bank_statements','scope_type'),('finance_bank_statements','scope_id'),('finance_bank_statements','bank_account'),('finance_bank_statements','period_month'),('finance_bank_statements','opening_balance'),('finance_bank_statements','transaction_from'),('finance_bank_statements','transaction_to'),('finance_bank_statements','remittance_paid_next_month'),('finance_bank_statements','source'),('finance_bank_statements','status'),('finance_bank_statements','lines'),('finance_bank_statements','created_by'),('finance_bank_statements','updated_by'),('finance_bank_statements','created_at'),('finance_bank_statements','updated_at'),
      ('finance_weekly_budgets','id'),('finance_weekly_budgets','branch'),('finance_weekly_budgets','period_month'),('finance_weekly_budgets','allocations'),('finance_weekly_budgets','created_by'),('finance_weekly_budgets','updated_by'),('finance_weekly_budgets','created_at'),('finance_weekly_budgets','updated_at'),
      ('finance_weekly_budget_requests','id'),('finance_weekly_budget_requests','branch'),('finance_weekly_budget_requests','period_month'),('finance_weekly_budget_requests','week_no'),('finance_weekly_budget_requests','sunday_date'),('finance_weekly_budget_requests','head'),('finance_weekly_budget_requests','account'),('finance_weekly_budget_requests','details'),('finance_weekly_budget_requests','requested_amount'),('finance_weekly_budget_requests','approved_amount'),('finance_weekly_budget_requests','payee'),('finance_weekly_budget_requests','over_budget'),('finance_weekly_budget_requests','status'),('finance_weekly_budget_requests','prepared_by'),('finance_weekly_budget_requests','prepared_by_name'),('finance_weekly_budget_requests','prepared_at'),('finance_weekly_budget_requests','branch_pastor_by'),('finance_weekly_budget_requests','branch_pastor_name'),('finance_weekly_budget_requests','branch_pastor_at'),('finance_weekly_budget_requests','witness_by'),('finance_weekly_budget_requests','witness_name'),('finance_weekly_budget_requests','witness_at'),('finance_weekly_budget_requests','zonal_approver_role'),('finance_weekly_budget_requests','zonal_approved_by'),('finance_weekly_budget_requests','zonal_approved_name'),('finance_weekly_budget_requests','zonal_approved_at'),('finance_weekly_budget_requests','reject_reason'),('finance_weekly_budget_requests','created_at'),('finance_weekly_budget_requests','updated_at'),
      ('finance_weekly_cash_certificates','id'),('finance_weekly_cash_certificates','branch'),('finance_weekly_cash_certificates','period_month'),('finance_weekly_cash_certificates','week_no'),('finance_weekly_cash_certificates','service_date'),('finance_weekly_cash_certificates','denomination_counts'),('finance_weekly_cash_certificates','other_contributions'),('finance_weekly_cash_certificates','cash_before_bank'),('finance_weekly_cash_certificates','bank_balance'),('finance_weekly_cash_certificates','total_cash'),('finance_weekly_cash_certificates','prepared_by_name'),('finance_weekly_cash_certificates','treasurer_name'),('finance_weekly_cash_certificates','witness_name'),('finance_weekly_cash_certificates','created_by'),('finance_weekly_cash_certificates','updated_by'),('finance_weekly_cash_certificates','created_at'),('finance_weekly_cash_certificates','updated_at'),
      ('finance_requisition_links','branch'),('finance_requisition_links','token'),('finance_requisition_links','passcode_hash'),('finance_requisition_links','updated_by'),('finance_requisition_links','updated_at'),
      ('finance_requisitions','id'),('finance_requisitions','branch'),('finance_requisitions','requester_name'),('finance_requisitions','requester_phone'),('finance_requisitions','requester_email'),('finance_requisitions','department'),('finance_requisitions','purpose'),('finance_requisitions','items'),('finance_requisitions','total_amount'),('finance_requisitions','account_name'),('finance_requisitions','account_number'),('finance_requisitions','bank_name'),('finance_requisitions','status'),('finance_requisitions','approval_note'),('finance_requisitions','approved_by'),('finance_requisitions','approved_by_name'),('finance_requisitions','approved_at'),('finance_requisitions','rejected_reason'),('finance_requisitions','included_in_weekly_budget'),('finance_requisitions','included_at'),('finance_requisitions','included_by'),('finance_requisitions','created_at'),('finance_requisitions','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
