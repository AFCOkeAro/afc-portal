-- 0260: event-finance actor names + Directus finance policy repair (Dec 2026).
--
-- 1. transaction_by_name records the person who actually did a finance
--    transaction (expense, income, retirement or allocation). It defaults to
--    the signed-in user's display name in the server routes, but can be
--    edited to name whoever paid/received the money.
-- 2. Production Directus policies were missing create grants on event_expenses,
--    event_income, event_settlements and event_fund_allocations (and had no
--    expense_categories rows at all), even though the role matrix grants them.
--    Restore the missing rows idempotently with the same scope filters as the
--    readable event-finance registers so staff writes never hit a policy 403.
-- 3. Append transaction_by_name to Directus field metadata/permissions.

ALTER TABLE event_expenses ADD COLUMN IF NOT EXISTS transaction_by_name text;
ALTER TABLE event_income ADD COLUMN IF NOT EXISTS transaction_by_name text;
ALTER TABLE event_settlements ADD COLUMN IF NOT EXISTS transaction_by_name text;
ALTER TABLE event_fund_allocations ADD COLUMN IF NOT EXISTS transaction_by_name text;

COMMENT ON COLUMN event_expenses.transaction_by_name IS
  'Person who actually did the transaction (0260); defaults to the signed-in recorder name.';
COMMENT ON COLUMN event_income.transaction_by_name IS
  'Person who actually received the income (0260); defaults to the signed-in recorder name.';
COMMENT ON COLUMN event_settlements.transaction_by_name IS
  'Person who actually returned the excess funds (0260); defaults to the signed-in recorder name.';
COMMENT ON COLUMN event_fund_allocations.transaction_by_name IS
  'Person who actually released the funds (0260); defaults to the signed-in recorder name.';

GRANT SELECT (transaction_by_name), INSERT (transaction_by_name), UPDATE (transaction_by_name)
  ON event_expenses TO directus_app;
GRANT SELECT (transaction_by_name), INSERT (transaction_by_name), UPDATE (transaction_by_name)
  ON event_income TO directus_app;
GRANT SELECT (transaction_by_name), INSERT (transaction_by_name), UPDATE (transaction_by_name)
  ON event_settlements TO directus_app;
GRANT SELECT (transaction_by_name), INSERT (transaction_by_name), UPDATE (transaction_by_name)
  ON event_fund_allocations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = fields || ',transaction_by_name'
     WHERE collection IN (
             'event_expenses', 'event_income', 'event_settlements',
             'event_fund_allocations'
           )
       AND fields IS NOT NULL
       AND fields <> '*'
       AND NOT ('transaction_by_name' = ANY(string_to_array(fields, ',')));
  END IF;

  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, v.field
  FROM (VALUES
    ('event_expenses', 'transaction_by_name'),
    ('event_income', 'transaction_by_name'),
    ('event_settlements', 'transaction_by_name'),
    ('event_fund_allocations', 'transaction_by_name')
  ) AS v(collection, field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = v.collection AND f.field = v.field
  );
END $$;

-- Restore missing Directus permission rows for the finance registers per the
-- role matrix: Area Admin read/create/update (all rows), Branch Admin
-- read/create/update (own branch), Zone Admin read (own zone); expense
-- categories are readable by all staff policies and writable by area admins.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO directus_permissions
    (policy, collection, action, permissions, fields)
  SELECT p.id, c.collection, a.action, NULL, '*'
  FROM directus_policies p
  CROSS JOIN (VALUES
    ('event_expenses'),
    ('event_income'),
    ('event_settlements'),
    ('event_fund_allocations')
  ) AS c(collection)
  CROSS JOIN (VALUES ('read'), ('create'), ('update')) AS a(action)
  WHERE p.name = 'Area Admin Policy'
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions dp
      WHERE dp.policy = p.id
        AND dp.collection = c.collection
        AND dp.action = a.action
    );

  INSERT INTO directus_permissions
    (policy, collection, action, permissions, fields)
  SELECT p.id, c.collection, a.action,
         '{"branch":{"_in":"$CURRENT_USER.branch_ids"}}'::jsonb,
         '*'
  FROM directus_policies p
  CROSS JOIN (VALUES
    ('event_expenses'),
    ('event_income'),
    ('event_settlements'),
    ('event_fund_allocations')
  ) AS c(collection)
  CROSS JOIN (VALUES ('read'), ('create'), ('update')) AS a(action)
  WHERE p.name = 'Branch Admin Policy'
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions dp
      WHERE dp.policy = p.id
        AND dp.collection = c.collection
        AND dp.action = a.action
    );

  INSERT INTO directus_permissions
    (policy, collection, action, permissions, fields)
  SELECT p.id, c.collection, 'read',
         '{"_or":[{"zone":{"_eq":"$CURRENT_USER.zone"}},{"zone":{"_in":"$CURRENT_USER.zone_ids"}}]}'::jsonb,
         '*'
  FROM directus_policies p
  CROSS JOIN (VALUES
    ('event_expenses'),
    ('event_income'),
    ('event_settlements'),
    ('event_fund_allocations')
  ) AS c(collection)
  WHERE p.name = 'Zone Admin Policy'
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions dp
      WHERE dp.policy = p.id
        AND dp.collection = c.collection
        AND dp.action = 'read'
    );

  INSERT INTO directus_permissions
    (policy, collection, action, permissions, fields)
  SELECT p.id, 'expense_categories', a.action, NULL, '*'
  FROM directus_policies p
  CROSS JOIN (VALUES ('read'), ('create'), ('update')) AS a(action)
  WHERE p.name = 'Area Admin Policy'
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions dp
      WHERE dp.policy = p.id
        AND dp.collection = 'expense_categories'
        AND dp.action = a.action
    );

  INSERT INTO directus_permissions
    (policy, collection, action, permissions, fields)
  SELECT p.id, 'expense_categories', 'read', NULL, '*'
  FROM directus_policies p
  WHERE p.name IN (
      'Branch Admin Policy',
      'Zone Admin Policy',
      'Department Leader Policy',
      'Volunteer Policy'
    )
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions dp
      WHERE dp.policy = p.id
        AND dp.collection = 'expense_categories'
        AND dp.action = 'read'
    );
END $$;
