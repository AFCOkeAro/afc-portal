-- Suite 215: departmental returns ledger (0301).

\i services/directus/schema/migrations/20261230_0301_event_departmental_returns.sql
\i services/directus/schema/migrations/20261230_0301_event_departmental_returns.sql

DO $$
DECLARE
  v_event uuid;
  v_return uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_departmental_returns') IS NOT NULL,
    'departmental_returns', 'event_departmental_returns table exists');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.event_departmental_returns', 'SELECT')
    AND has_column_privilege('directus_app', 'event_departmental_returns', 'category_key', 'INSERT')
    AND has_column_privilege('directus_app', 'event_departmental_returns', 'voided_at', 'UPDATE'),
    'departmental_returns', 'directus_app has the ledger grants');

  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'public.event_departmental_returns', 'DELETE'),
    'departmental_returns', 'directus_app cannot hard-delete departmental returns');

  INSERT INTO events (title, start_at, end_at)
    VALUES ('Departmental Return Probe', now(), now())
    RETURNING id INTO v_event;
  INSERT INTO event_departmental_returns
    (event, department_label, category_key, amount, returned_on, transaction_by_name)
    VALUES (v_event, 'Feeding Department', 'feeding', 13950, CURRENT_DATE, 'Dept Treasurer')
    RETURNING id INTO v_return;

  PERFORM test_support.assert_true(
    (SELECT department_label FROM event_departmental_returns WHERE id = v_return) = 'Feeding Department'
    AND (SELECT category_key FROM event_departmental_returns WHERE id = v_return) = 'feeding',
    'departmental_returns', 'department and budget category are stored on the return');

  PERFORM test_support.assert_raises(NULL,
    format($q$INSERT INTO event_departmental_returns
              (event, department_label, category_key, amount, returned_on)
              VALUES (%L, '   ', 'feeding', 10, CURRENT_DATE)$q$, v_event::text),
    '23514', 'departmental_returns', 'blank department label is rejected');

  PERFORM test_support.assert_not_raises('directus_app',
    format($q$UPDATE event_departmental_returns
              SET voided_at = now(), voided_by = gen_random_uuid(),
                  void_reason = 'corrected', updated_at = now()
              WHERE id = %L$q$, v_return),
    'departmental_returns', 'directus_app can audited-void a return');

  DELETE FROM event_departmental_returns WHERE id = v_return;
  DELETE FROM events WHERE id = v_event;
END $$;

\i services/directus/schema/migrations/rollback/20261230_0301_event_departmental_returns.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_departmental_returns') IS NULL,
    'departmental_returns', 'rollback removes the departmental returns table');
END $$;

\i services/directus/schema/migrations/20261230_0301_event_departmental_returns.sql
