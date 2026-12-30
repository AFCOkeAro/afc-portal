-- Suite 212: event settlement budget category column (0298).

\i services/directus/schema/migrations/20261230_0298_event_settlement_category.sql
\i services/directus/schema/migrations/20261230_0298_event_settlement_category.sql

DO $$
DECLARE
  v_event uuid;
  v_settlement uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_settlements'
        AND column_name = 'category_key'
        AND data_type = 'text'
    ),
    'settlement_category', 'event_settlements.category_key column exists');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_settlements', 'category_key', 'SELECT')
    AND has_column_privilege('directus_app', 'event_settlements', 'category_key', 'INSERT')
    AND has_column_privilege('directus_app', 'event_settlements', 'category_key', 'UPDATE'),
    'settlement_category', 'directus_app can read and save settlement category');

  INSERT INTO events (title, start_at, end_at)
    VALUES ('Settlement Category Probe', now(), now())
    RETURNING id INTO v_event;
  INSERT INTO event_settlements (event, retired_to, retired_to_label, amount, retired_on, category_key)
    VALUES (v_event, 'parent_church', 'Parent church account', 15, CURRENT_DATE, 'feeding')
    RETURNING id INTO v_settlement;

  PERFORM test_support.assert_true(
    (SELECT category_key FROM event_settlements WHERE id = v_settlement) = 'feeding',
    'settlement_category', 'settlement stores its budget category');

  DELETE FROM event_settlements WHERE id = v_settlement;
  DELETE FROM events WHERE id = v_event;
END $$;

\i services/directus/schema/migrations/rollback/20261230_0298_event_settlement_category.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_settlements'
        AND column_name = 'category_key'
    ),
    'settlement_category', 'rollback removes the settlement category column');
END $$;

\i services/directus/schema/migrations/20261230_0298_event_settlement_category.sql
