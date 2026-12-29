-- 0275: real finance module — chart of accounts, weekly remittances, monthly
-- financial statements, budgets and budget lines (batch 80).
-- Seeds only the workbook-derived chart of accounts and migrates existing
-- confirmed simplified monthly records into archived statements; no new
-- operational finance data is seeded while final templates are pending.

CREATE TABLE IF NOT EXISTS finance_accounts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sage_code   text,
  qb_code     text,
  name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 240),
  section     text NOT NULL CHECK (section IN ('income','intercompany','capital','programme','recurrent','remittance')),
  scope_level text NOT NULL DEFAULT 'both' CHECK (scope_level IN ('branch','area','both')),
  sort_order  integer NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS finance_accounts_scope_sage_uidx
  ON finance_accounts (scope_level, coalesce(sage_code, ''), lower(name));
CREATE INDEX IF NOT EXISTS finance_accounts_section_idx
  ON finance_accounts (section, sort_order, name);

CREATE TABLE IF NOT EXISTS finance_weekly_remittances (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch           uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  period_month     date NOT NULL CHECK (extract(day from period_month) = 1),
  week_no          integer NOT NULL CHECK (week_no BETWEEN 1 AND 5),
  week_date        date,
  tithes_offerings numeric(14,2) NOT NULL DEFAULT 0 CHECK (tithes_offerings >= 0),
  payments         jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes            text,
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','confirmed')),
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT finance_weekly_remittances_once UNIQUE (branch, period_month, week_no)
);
CREATE INDEX IF NOT EXISTS finance_weekly_remittances_period_idx
  ON finance_weekly_remittances (branch, period_month);

CREATE TABLE IF NOT EXISTS finance_monthly_statements (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type     text NOT NULL CHECK (scope_type IN ('branch','area')),
  scope_id       uuid NOT NULL,
  period_month   date NOT NULL CHECK (extract(day from period_month) = 1),
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','confirmed')),
  lines          jsonb NOT NULL DEFAULT '{}'::jsonb,
  bank_accounts  jsonb NOT NULL DEFAULT '[]'::jsonb,
  cash_in_hand   numeric(14,2) NOT NULL DEFAULT 0 CHECK (cash_in_hand >= 0),
  reconciliation jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes          text,
  prepared_by    uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT finance_monthly_statements_once UNIQUE (scope_type, scope_id, period_month)
);
CREATE INDEX IF NOT EXISTS finance_monthly_statements_period_idx
  ON finance_monthly_statements (period_month, scope_type);

CREATE TABLE IF NOT EXISTS finance_budgets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type  text NOT NULL CHECK (scope_type IN ('branch','zone','area')),
  scope_id    uuid NOT NULL,
  fiscal_year integer NOT NULL CHECK (fiscal_year BETWEEN 2000 AND 2100),
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','locked')),
  notes       text,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT finance_budgets_once UNIQUE (scope_type, scope_id, fiscal_year)
);

CREATE TABLE IF NOT EXISTS finance_budget_lines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  budget      uuid NOT NULL REFERENCES finance_budgets(id) ON DELETE CASCADE,
  account     uuid NOT NULL REFERENCES finance_accounts(id) ON DELETE RESTRICT,
  amount      numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  monthly_phasing jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT finance_budget_lines_once UNIQUE (budget, account)
);
CREATE INDEX IF NOT EXISTS finance_budget_lines_budget_idx
  ON finance_budget_lines (budget);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT ON finance_accounts, finance_weekly_remittances, finance_monthly_statements, finance_budgets, finance_budget_lines TO directus_app;
    GRANT INSERT, UPDATE, DELETE ON finance_accounts, finance_weekly_remittances, finance_monthly_statements, finance_budgets, finance_budget_lines TO directus_app;
  END IF;
END $$;
REVOKE ALL ON finance_accounts, finance_weekly_remittances, finance_monthly_statements, finance_budgets, finance_budget_lines FROM PUBLIC;

INSERT INTO finance_accounts (sage_code, qb_code, name, section, scope_level, sort_order) VALUES
  ('801001-BR', '5011001', 'Tithes & Offering', 'income', 'branch', 1001),
  ('802008-BR', '5011002', 'other Offerings', 'income', 'branch', 1002),
  ('802008-BR', '5011301', 'Donation', 'income', 'branch', 1003),
  ('802008-BR', '5011402', 'Other Contributions', 'income', 'branch', 1004),
  ('802003-BR', '5011702', 'Farm Income', 'income', 'branch', 1005),
  ('802009-BR', '5011801', 'Kitchen Sales', 'income', 'branch', 1006),
  ('802009-BR', '5011201', 'Other Receipts', 'income', 'branch', 1007),
  ('701004-00', '1130203', 'Loan from Other Churches', 'income', 'branch', 1008),
  ('700101-BR', '2011043', 'Igbesa Contribution', 'income', 'branch', 1009),
  ('700101-DT', '1130702', 'Intervention', 'income', 'branch', 1010),
  ('600101-BR', '1110101', 'Land', 'capital', 'branch', 3001),
  ('600102-BR', '1110104', 'Building', 'capital', 'branch', 3002),
  ('600103-BR', '1110201', 'Funiture & Fittings', 'capital', 'branch', 3003),
  ('600104-BR', '1110300', 'Motor Vehicles', 'capital', 'branch', 3004),
  ('600106-BR', '1110501', 'Generator', 'capital', 'branch', 3005),
  ('600103-BR', '1110701', 'Airconditioners', 'capital', 'branch', 3006),
  ('600103-BR', '1110702', 'Inverters', 'capital', 'branch', 3007),
  ('600103-BR', '1110703', 'Fridges', 'capital', 'branch', 3008),
  ('600109-BR', '1110801', 'Computer System', 'capital', 'branch', 3009),
  ('600110-BR', '1110901', 'Musical Instruments', 'capital', 'branch', 3010),
  ('600115-BR', '1111201', 'Electronics Gadget', 'capital', 'branch', 3011),
  ('904002-BR', '6027001', 'Special day programmes', 'programme', 'branch', 4001),
  ('904002-BR', '6021401', 'AVS Programme Expenses', 'programme', 'branch', 4002),
  ('905005-BR', '6021701', 'Camp Meeting - General Expenses', 'programme', 'branch', 4003),
  ('902001-BR', '6025503', 'Concert Expenses', 'programme', 'branch', 4004),
  ('904002-BR', '6021402', 'Revivals & A.V.S Retreat', 'programme', 'branch', 4005),
  ('904002-BR', '6025701', 'Outreaches', 'programme', 'branch', 4006),
  ('904002-BR', '6027703', 'Youth Leader Capacity Building', 'programme', 'branch', 4007),
  ('904002-BR', '6027704', 'International Youth Camp- IYC', 'programme', 'branch', 4008),
  ('904002-BR', '6027707', 'Other Youth Program', 'programme', 'branch', 4009),
  ('901004-BR', '6026608', 'Repairs - Building', 'recurrent', 'branch', 5001),
  ('901003-BR', '6026607', 'Repairs - Motor Vehicle', 'recurrent', 'branch', 5002),
  ('901002-BR', '6026601', 'Repairs - Generator', 'recurrent', 'branch', 5003),
  ('901006-BR', '6026610', 'Repairs- Electronics', 'recurrent', 'branch', 5004),
  ('901007-BR', '6026611', 'Repairs General', 'recurrent', 'branch', 5005),
  ('901005-BR', '6026609', 'Repairs -Furniture & Fittings', 'recurrent', 'branch', 5006),
  ('901007-BR', '6026605', 'Repairs- Electricals', 'recurrent', 'branch', 5007),
  ('901007-BR', '6026606', 'Repairs- Musical Instruments', 'recurrent', 'branch', 5008),
  ('902005-BR', '6027605', 'Entertainment', 'recurrent', 'branch', 5009),
  ('902005-BR', '6024503', 'Kitchen Expenses', 'recurrent', 'branch', 5010),
  ('908002-BR', '6024701', 'First Aid Expenses', 'recurrent', 'branch', 5011),
  ('908002-BR', '6026701', 'Cleaning & Sanitation', 'recurrent', 'branch', 5012),
  ('908002-BR', '6026802', 'Security Expenses', 'recurrent', 'branch', 5013),
  ('908002-BR', '6021801', 'Christmas Decoration', 'recurrent', 'branch', 5014),
  ('908002-BR', '6027502', 'Waste Management', 'recurrent', 'branch', 5015),
  ('902009-BR', '6027603', 'Workers Welfare', 'recurrent', 'branch', 5016),
  ('906003-BR', '6025203', 'Internet & Accessories', 'recurrent', 'branch', 5017),
  ('906001-BR', '6024601', 'COT/ Bank Charges', 'recurrent', 'branch', 5018),
  ('908001-BR', '6027606', 'Charity', 'recurrent', 'branch', 5019),
  ('901001-BR', '6027501', 'Electricity', 'recurrent', 'branch', 5020),
  ('908005-BR', '6024401', 'Farm Expenses', 'recurrent', 'branch', 5021),
  ('902002-BR', '6025801', 'Full-Time Workers Expenses', 'recurrent', 'branch', 5022),
  ('902002-BR', '6025804', 'Salaries & Wages', 'recurrent', 'branch', 5023),
  ('903005-BR', '6021602', 'Stationery/ Books e.t.c', 'recurrent', 'branch', 5024),
  ('903003-BR', '6025201', 'Postages & Couriers', 'recurrent', 'branch', 5025),
  ('907002-BR', '6012001', 'Fuel & Lubricant (DIESEL)- Generator', 'recurrent', 'branch', 5026),
  ('907002-BR', '6012002', 'Fuel & Lubricant (PMS)- Vehicle', 'recurrent', 'branch', 5027),
  ('901003-BR', '6025303', 'Licences, Permits & Others', 'recurrent', 'branch', 5028),
  ('902009-BR', '6025401', 'Mission House Building Repairs', 'recurrent', 'branch', 5029),
  ('905004-BR', '6021201', 'Hotel & Sustenance Expenses', 'recurrent', 'branch', 5030),
  ('903008-BR', '6026501', 'Rents & Rates', 'recurrent', 'branch', 5031),
  ('908002-BR', '6025601', 'Office Expenses', 'recurrent', 'branch', 5032),
  ('903007-BR', '6025202', 'Telephone Expenses', 'recurrent', 'branch', 5033),
  ('902007-BR', '6025101', 'Funeral Expenses', 'recurrent', 'branch', 5034),
  ('903006-BR', '6027403', 'Travelling Expenses', 'recurrent', 'branch', 5035),
  ('701004-00', '1130203', 'Loan Repayment', 'recurrent', 'branch', 5036),
  ('908004-BR', '6025901', 'Printing expenses', 'recurrent', 'branch', 5037),
  ('700101-BR', '2011043', 'Igbesa Contributon to Area', 'recurrent', 'branch', 5038),
  ('904002-BR', '6025700', 'Radio/ Television Outreaches', 'recurrent', 'branch', 5039),
  ('700101-BR', '2011016', 'Branch 20% Missionary Transferred to Area', 'remittance', 'branch', 6001),
  ('700101-BR', '2011016', 'Branch 10% Missionary Transferred to Area', 'remittance', 'branch', 6002),
  ('700101-BR', '2011011', 'Branch contributions for Area joint activities', 'remittance', 'branch', 6003),
  ('700101-BR', '2011011', 'Branch contributions for Zonal joint activities', 'remittance', 'branch', 6004),
  ('700101-BR', '1130702', 'Branch 10% Intervention Funds', 'remittance', 'branch', 6005),
  ('801001-DT', '5011001', 'Tithes & Offering', 'income', 'area', 1011),
  ('802008-DT', '5011002', 'other Offerings', 'income', 'area', 1012),
  ('802008-DT', '5011301', 'Donation', 'income', 'area', 1013),
  ('802008-DT', '5011402', 'Other Contributions', 'income', 'area', 1014),
  ('802003-DT', '5011702', 'Farm Income', 'income', 'area', 1015),
  ('802009-DT', '5011801', 'Kitchen Sales', 'income', 'area', 1016),
  ('802009-DT', '5011201', 'Other Receipts', 'income', 'area', 1017),
  ('701004-00', '1130203', 'Loan from Other Churches', 'income', 'area', 1018),
  ('700101-DT', '2011043', 'Igbesa Contribution Area', 'income', 'area', 1019),
  ('700101-DT', '1130702', 'Intervention  From WECA', 'income', 'area', 1020),
  ('700101-DT', '2011016', '20% Missionary fund received from Branches', 'intercompany', 'area', 2001),
  ('700101-DT', '2011016', '10% Missionary Fund Received from Branches', 'intercompany', 'area', 2002),
  ('700101-DT', '2011043', 'Igbesa Contribution - from Branches', 'intercompany', 'area', 2003),
  ('701004-00', '1130206', 'Loan from WECA', 'intercompany', 'area', 2004),
  ('700101-DT', '1130702', 'Intervention (Repayment) From Branches', 'intercompany', 'area', 2005),
  ('700101-DT', '2011011', 'Branch contributions for Area joint activities', 'intercompany', 'area', 2006),
  ('700101-DT', '2011011', 'Branch contributions for Zonal joint activities', 'intercompany', 'area', 2007),
  ('630012-00', '1140207', 'Bank withdrawal', 'income', 'area', 1021),
  ('620001-DT', '1140101', 'Cash Lodgements', 'income', 'area', 1022),
  ('600101-DT', '1110101', 'Land', 'capital', 'area', 3012),
  ('600102-DT', '1110104', 'Building', 'capital', 'area', 3013),
  ('600103-DT', '1110201', 'Funiture & Fittings', 'capital', 'area', 3014),
  ('600104-DT', '1110300', 'Motor Vehicles', 'capital', 'area', 3015),
  ('600106-DT', '1110501', 'Generator', 'capital', 'area', 3016),
  ('600103-DT', '1110701', 'Airconditioners', 'capital', 'area', 3017),
  ('600103-DT', '1110702', 'Inverters', 'capital', 'area', 3018),
  ('600103-DT', '1110703', 'Fridges', 'capital', 'area', 3019),
  ('600109-DT', '1110801', 'Computer System', 'capital', 'area', 3020),
  ('600110-DT', '1110901', 'Musical Instruments', 'capital', 'area', 3021),
  ('600115-DT', '1111201', 'Electronics Gadget', 'capital', 'area', 3022),
  ('904002-DT', '6027001', 'Special day programmes', 'programme', 'area', 4010),
  ('904002-DT', '6021401', 'AVS Programme Expenses', 'programme', 'area', 4011),
  ('905005-DT', '6021701', 'Camp Meeting - General Expenses', 'programme', 'area', 4012),
  ('902001-DT', '6025503', 'Concert Expenses', 'programme', 'area', 4013),
  ('904002-DT', '6021402', 'Revivals & A.V.S Retreat', 'programme', 'area', 4014),
  ('904002-DT', '6025701', 'Outreaches', 'programme', 'area', 4015),
  ('904002-DT', '6027703', 'Youth Leader Capacity Building', 'programme', 'area', 4016),
  ('904002-DT', '6027704', 'International Youth Camp- IYC', 'programme', 'area', 4017),
  ('904002-DT', '6027707', 'Other Youth Program', 'programme', 'area', 4018),
  ('901004-DT', '6026608', 'Repairs - Building', 'recurrent', 'area', 5040),
  ('901003-DT', '6026607', 'Repairs - Motor Vehicle', 'recurrent', 'area', 5041),
  ('901002-DT', '6026601', 'Repairs - Generator', 'recurrent', 'area', 5042),
  ('901006-DT', '6026610', 'Repairs- Electronics', 'recurrent', 'area', 5043),
  ('901007-DT', '6026611', 'Repairs General', 'recurrent', 'area', 5044),
  ('901005-DT', '6026609', 'Repairs -Furniture & Fittings', 'recurrent', 'area', 5045),
  ('901007-DT', '6026605', 'Repairs- Electricals', 'recurrent', 'area', 5046),
  ('901007-DT', '6026606', 'Repairs- Musical Instruments', 'recurrent', 'area', 5047),
  ('902005-DT', '6027605', 'Entertainment', 'recurrent', 'area', 5048),
  ('902005-DT', '6024503', 'Kitchen Expenses', 'recurrent', 'area', 5049),
  ('908002-DT', '6024701', 'First Aid Expenses', 'recurrent', 'area', 5050),
  ('908002-DT', '6026701', 'Cleaning & Sanitation', 'recurrent', 'area', 5051),
  ('908002-DT', '6026802', 'Security Expenses', 'recurrent', 'area', 5052),
  ('908002-DT', '6021801', 'Christmas Decoration', 'recurrent', 'area', 5053),
  ('908002-DT', '6027502', 'Waste Management', 'recurrent', 'area', 5054),
  ('902009-DT', '6027603', 'Workers Welfare', 'recurrent', 'area', 5055),
  ('906003-DT', '6025203', 'Internet & Accessories', 'recurrent', 'area', 5056),
  ('906001-DT', '6024601', 'COT/ Bank Charges', 'recurrent', 'area', 5057),
  ('908001-DT', '6027606', 'Charity', 'recurrent', 'area', 5058),
  ('901001-DT', '6027501', 'Electricity', 'recurrent', 'area', 5059),
  ('908005-DT', '6024401', 'Farm Expenses', 'recurrent', 'area', 5060),
  ('902002-DT', '6025801', 'Full-Time Workers Expenses', 'recurrent', 'area', 5061),
  ('902002-DT', '6025804', 'Salaries & Wages', 'recurrent', 'area', 5062),
  ('903005-DT', '6021602', 'Stationery/ Books e.t.c', 'recurrent', 'area', 5063),
  ('903003-DT', '6025201', 'Postages & Couriers', 'recurrent', 'area', 5064),
  ('907002-DT', '6012001', 'Fuel & Lubricant (DIESEL)- Generator', 'recurrent', 'area', 5065),
  ('907002-DT', '6012002', 'Fuel & Lubricant (PMS)- Vehicle', 'recurrent', 'area', 5066),
  ('901003-DT', '6025303', 'Licences, Permits & Others', 'recurrent', 'area', 5067),
  ('902009-DT', '6025401', 'Mission House Building Repairs', 'recurrent', 'area', 5068),
  ('905004-DT', '6021201', 'Hotel & Sustenance Expenses', 'recurrent', 'area', 5069),
  ('903008-DT', '6026501', 'Rents & Rates', 'recurrent', 'area', 5070),
  ('908002-DT', '6025601', 'Office Expenses', 'recurrent', 'area', 5071),
  ('903007-DT', '6025202', 'Telephone Expenses', 'recurrent', 'area', 5072),
  ('902007-DT', '6025101', 'Funeral Expenses', 'recurrent', 'area', 5073),
  ('903006-DT', '6027403', 'Travelling Expenses', 'recurrent', 'area', 5074),
  ('701004-00', '1130203', 'Loan Repayment', 'recurrent', 'area', 5075),
  ('908004-DT', '6025901', 'Printing expenses', 'recurrent', 'area', 5076),
  ('700101-DT', '2011043', 'Igbesa Contribution to Area', 'recurrent', 'area', 5077),
  ('904002-DT', '6025700', 'Radio/ Television Outreaches', 'recurrent', 'area', 5078),
  ('700101-DT', '2011017', 'Area 20% MF transferred to WECA', 'remittance', 'area', 6006),
  ('700101-DT', '2011016', 'Branches 20% MF transferred to WECA', 'remittance', 'area', 6007),
  ('700101-DT', '2011016', 'Branches 10% MF transferred to WECA', 'remittance', 'area', 6008),
  ('700101-DT', '2011043', 'Igbesa contribution transferred  to WECA', 'remittance', 'area', 6009),
  ('700101-DT', '1130702', 'Area Refund of Intervention to WECA', 'remittance', 'area', 6010),
  ('700101-DT', '1130702', 'Branches Refund of Intervention to WECA', 'remittance', 'area', 6011)
ON CONFLICT (scope_level, (coalesce(sage_code, '')), (lower(name))) DO NOTHING;

-- Directus metadata (the portal uses the server token for these registers and
-- its route-level capabilities enforce the real permission boundary).
DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability) VALUES
    ('finance_accounts', 'list-tree', 'Workbook-derived finance chart of accounts (0275).', false, false, 'all'),
    ('finance_weekly_remittances', 'calendar-days', 'Weekly branch remittance schedule (0275).', false, false, 'all'),
    ('finance_monthly_statements', 'file-text', 'Branch/area monthly financial statements (0275).', false, false, 'all'),
    ('finance_budgets', 'target', 'Finance budgets by scope and year (0275).', false, false, 'all'),
    ('finance_budget_lines', 'list', 'Finance budget lines by account (0275).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field FROM (VALUES
      ('finance_accounts','id'),('finance_accounts','sage_code'),('finance_accounts','qb_code'),('finance_accounts','name'),('finance_accounts','section'),('finance_accounts','scope_level'),('finance_accounts','sort_order'),('finance_accounts','active'),('finance_accounts','created_at'),('finance_accounts','updated_at'),
      ('finance_weekly_remittances','id'),('finance_weekly_remittances','branch'),('finance_weekly_remittances','period_month'),('finance_weekly_remittances','week_no'),('finance_weekly_remittances','week_date'),('finance_weekly_remittances','tithes_offerings'),('finance_weekly_remittances','payments'),('finance_weekly_remittances','notes'),('finance_weekly_remittances','status'),('finance_weekly_remittances','created_by'),('finance_weekly_remittances','created_at'),('finance_weekly_remittances','updated_at'),
      ('finance_monthly_statements','id'),('finance_monthly_statements','scope_type'),('finance_monthly_statements','scope_id'),('finance_monthly_statements','period_month'),('finance_monthly_statements','status'),('finance_monthly_statements','lines'),('finance_monthly_statements','bank_accounts'),('finance_monthly_statements','cash_in_hand'),('finance_monthly_statements','reconciliation'),('finance_monthly_statements','notes'),('finance_monthly_statements','prepared_by'),('finance_monthly_statements','created_at'),('finance_monthly_statements','updated_at'),
      ('finance_budgets','id'),('finance_budgets','scope_type'),('finance_budgets','scope_id'),('finance_budgets','fiscal_year'),('finance_budgets','status'),('finance_budgets','notes'),('finance_budgets','created_by'),('finance_budgets','created_at'),('finance_budgets','updated_at'),
      ('finance_budget_lines','id'),('finance_budget_lines','budget'),('finance_budget_lines','account'),('finance_budget_lines','amount'),('finance_budget_lines','monthly_phasing')
    ) AS v(collection, field)
    WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection = v.collection AND f.field = v.field);
  END IF;
END $$;

-- Preserve existing production simplified monthly records in the new
-- statement archive without overwriting any statement already entered there.
DO $$
DECLARE
  v_tithes uuid;
  v_intervention uuid;
BEGIN
  IF to_regclass('public.weca_returns') IS NULL
     OR to_regclass('public.branch_financial_records') IS NULL
     OR to_regclass('public.finance_monthly_statements') IS NULL THEN
    RETURN;
  END IF;
  SELECT id INTO v_tithes FROM finance_accounts
    WHERE scope_level = 'branch' AND section = 'income' AND name = 'Tithes & Offering'
    LIMIT 1;
  SELECT id INTO v_intervention FROM finance_accounts
    WHERE scope_level = 'branch' AND section = 'income' AND name = 'Intervention'
    LIMIT 1;
  IF v_tithes IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO finance_monthly_statements
    (scope_type, scope_id, period_month, status, lines, bank_accounts,
     cash_in_hand, reconciliation, notes, prepared_by, created_at, updated_at)
  SELECT
    'branch',
    r.branch,
    date_trunc('month', f.month)::date,
    'confirmed',
    jsonb_build_object(
      v_tithes::text,
      jsonb_build_object('bank', null, 'cash', null, 'total', f.income)
    ) || CASE
      WHEN v_intervention IS NOT NULL AND COALESCE(f.intervention, 0) <> 0 THEN
        jsonb_build_object(
          v_intervention::text,
          jsonb_build_object('bank', null, 'cash', null, 'total', f.intervention)
        )
      ELSE '{}'::jsonb
    END,
    '[]'::jsonb,
    0,
    jsonb_build_object(
      'legacy', jsonb_build_object(
        'source', 'weca_returns',
        'return_id', r.id,
        'formula_version', r.formula_version,
        'computed_mf', r.computed_mf,
        'computed_area', r.computed_area,
        'computed_savings', r.computed_savings,
        'computed_intervention', r.computed_intervention,
        'computed_faith_city', r.computed_faith_city,
        'total_due', r.total_due,
        'income', f.income,
        'intervention', f.intervention,
        'faith_city', f.faith_city
      )
    ),
    'Migrated from the simplified WECA monthly record. Original values are preserved in reconciliation.legacy.',
    r.confirmed_by,
    COALESCE(r.confirmed_at, f.updated_at, now()),
    COALESCE(f.updated_at, now())
  FROM weca_returns r
  JOIN branch_financial_records f ON f.id = r.financial_record
  WHERE r.computation_status = 'confirmed'
    AND f.status = 'confirmed'
  ON CONFLICT (scope_type, scope_id, period_month) DO NOTHING;
END $$;
