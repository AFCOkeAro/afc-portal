-- 0286: Approved 2026 monthly financial statement line list (area scope):
-- adds the two authoritative joint-account lines and renames four lines to
-- match the bank reconciliation / financial statement template.
INSERT INTO finance_accounts (sage_code, qb_code, name, section, scope_level, sort_order) VALUES
  ('700101-DT', '2011011', 'Area contri transferred to Area joint account', 'intercompany', 'area', 2008),
  ('700101-DT', '2011011', 'Area HQ contributions for Area joint activities', 'remittance', 'area', 6012)
ON CONFLICT (scope_level, (coalesce(sage_code, '')), (lower(name))) DO NOTHING;

UPDATE finance_accounts SET name = 'Entertainment-REAL FOOD', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '902005-DT' AND qb_code = '6027605' AND name = 'Entertainment';
UPDATE finance_accounts SET name = 'Kitchen Expenses-HARDWARE e.g gas,plate etc', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '902005-DT' AND qb_code = '6024503' AND name = 'Kitchen Expenses';
UPDATE finance_accounts SET name = 'Fuel & Lubricant - Generator', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '907002-DT' AND qb_code = '6012001' AND name = 'Fuel & Lubricant (DIESEL)- Generator';
UPDATE finance_accounts SET name = 'Fuel & Lubricant - Vehicle', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '907002-DT' AND qb_code = '6012002' AND name = 'Fuel & Lubricant (PMS)- Vehicle';
