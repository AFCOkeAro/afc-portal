-- Rollback 0286 line list changes.
DELETE FROM finance_accounts
WHERE scope_level = 'area'
  AND sage_code = '700101-DT'
  AND name IN (
    'Area contri transferred to Area joint account',
    'Area HQ contributions for Area joint activities'
  );
UPDATE finance_accounts SET name = 'Entertainment', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '902005-DT' AND qb_code = '6027605' AND name = 'Entertainment-REAL FOOD';
UPDATE finance_accounts SET name = 'Kitchen Expenses', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '902005-DT' AND qb_code = '6024503' AND name = 'Kitchen Expenses-HARDWARE e.g gas,plate etc';
UPDATE finance_accounts SET name = 'Fuel & Lubricant (DIESEL)- Generator', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '907002-DT' AND qb_code = '6012001' AND name = 'Fuel & Lubricant - Generator';
UPDATE finance_accounts SET name = 'Fuel & Lubricant (PMS)- Vehicle', updated_at = now()
WHERE scope_level = 'area' AND sage_code = '907002-DT' AND qb_code = '6012002' AND name = 'Fuel & Lubricant - Vehicle';
