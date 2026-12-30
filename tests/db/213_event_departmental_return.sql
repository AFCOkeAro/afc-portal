-- Suite 213: Departmental return funding source (0299).

\i services/directus/schema/migrations/20261230_0299_event_departmental_return_source.sql
\i services/directus/schema/migrations/20261230_0299_event_departmental_return_source.sql

DO $$
DECLARE
  v_event uuid;
  v_income uuid;
  v_expense uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Departmental Return Probe', now(), now())
    RETURNING id INTO v_event;

  INSERT INTO event_income (event, source, amount, received_on)
    VALUES (v_event, 'departmental_return', 13950, CURRENT_DATE)
    RETURNING id INTO v_income;
  INSERT INTO event_expenses (event, category, funding_source, amount, spent_on)
    VALUES (v_event, 'feeding', 'departmental_return', 500, CURRENT_DATE)
    RETURNING id INTO v_expense;

  PERFORM test_support.assert_true(
    (SELECT source FROM event_income WHERE id = v_income) = 'departmental_return'
    AND (SELECT funding_source FROM event_expenses WHERE id = v_expense) = 'departmental_return',
    'departmental_return', 'income and expense ledgers accept departmental_return');

  PERFORM test_support.assert_raises(NULL,
    format($q$INSERT INTO event_income (event, source, amount, received_on)
              VALUES (%L, 'unknown_source', 10, CURRENT_DATE)$q$, v_event::text),
    '23514', 'departmental_return', 'unknown income source is still rejected');

  DELETE FROM event_income WHERE id = v_income;
  DELETE FROM event_expenses WHERE id = v_expense;
  DELETE FROM events WHERE id = v_event;
END $$;

\i services/directus/schema/migrations/rollback/20261230_0299_event_departmental_return_source.down.sql

DO $$
DECLARE
  v_event uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Departmental Return Rollback Probe', now(), now())
    RETURNING id INTO v_event;
  PERFORM test_support.assert_raises(NULL,
    format($q$INSERT INTO event_income (event, source, amount, received_on)
              VALUES (%L, 'departmental_return', 10, CURRENT_DATE)$q$, v_event::text),
    '23514', 'departmental_return', 'rollback rejects departmental_return again');
  DELETE FROM events WHERE id = v_event;
END $$;

\i services/directus/schema/migrations/20261230_0299_event_departmental_return_source.sql
