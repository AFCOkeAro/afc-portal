-- Suite 191: event-finance actor name columns + grants (0260).
\i services/directus/schema/migrations/20261223_0260_event_finance_actor_and_permissions.sql
\i services/directus/schema/migrations/20261223_0260_event_finance_actor_and_permissions.sql

DO $$
DECLARE
  v_event uuid;
  v_branch uuid;
  v_zone uuid;
  v_area uuid;
  v_expense uuid;
  v_income uuid;
  v_settlement uuid;
  v_allocation uuid;
BEGIN
  INSERT INTO areas (name, code)
    VALUES ('Test Finance Actor Area', 'TEST-FA-0260')
    RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code)
    VALUES (v_area, 'Test Finance Actor Zone', 'TEST-FZ-0260')
    RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Test Finance Actor Branch', 'TEST-FB-0260')
    RETURNING id INTO v_branch;
  INSERT INTO events (title, start_at, end_at, branch)
    VALUES ('Finance Actor Probe', now(), now(), v_branch)
    RETURNING id INTO v_event;

  INSERT INTO event_expenses (event, branch, zone, category, amount, spent_on, recorded_by, transaction_by_name)
    VALUES (v_event, v_branch, v_zone, 'venue', 10, CURRENT_DATE, NULL, 'Brother Paid')
    RETURNING id INTO v_expense;
  INSERT INTO event_income (event, branch, zone, source, amount, received_on, recorded_by, transaction_by_name)
    VALUES (v_event, v_branch, v_zone, 'offering', 20, CURRENT_DATE, NULL, 'Sister Received')
    RETURNING id INTO v_income;
  INSERT INTO event_settlements (event, branch, zone, retired_to, retired_to_label, amount, retired_on, recorded_by, transaction_by_name)
    VALUES (v_event, v_branch, v_zone, 'parent_church', 'Parent church account', 5, CURRENT_DATE, NULL, 'Treasurer Returned')
    RETURNING id INTO v_settlement;
  INSERT INTO event_fund_allocations (event, branch, zone, holder_label, amount, currency, purpose, allocated_on, recorded_by, transaction_by_name)
    VALUES (v_event, v_branch, v_zone, 'Team Leader', 30, 'NGN', 'Feeding', CURRENT_DATE, NULL, 'Coordinator Released')
    RETURNING id INTO v_allocation;

  PERFORM test_support.assert_true(
    (SELECT transaction_by_name FROM event_expenses WHERE id = v_expense) = 'Brother Paid'
    AND (SELECT transaction_by_name FROM event_income WHERE id = v_income) = 'Sister Received'
    AND (SELECT transaction_by_name FROM event_settlements WHERE id = v_settlement) = 'Treasurer Returned'
    AND (SELECT transaction_by_name FROM event_fund_allocations WHERE id = v_allocation) = 'Coordinator Released',
    'finance_actor_names', 'transaction_by_name stores on expenses, income, settlements and allocations');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_expenses', 'transaction_by_name', 'INSERT')
    AND has_column_privilege('directus_app', 'event_income', 'transaction_by_name', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_settlements', 'transaction_by_name', 'INSERT')
    AND has_column_privilege('directus_app', 'event_fund_allocations', 'transaction_by_name', 'UPDATE'),
    'finance_actor_names', 'directus_app can write transaction_by_name on all four ledgers');

  PERFORM test_support.assert_not_raises(
    NULL,
    format($q$UPDATE event_expenses SET transaction_by_name = 'Changed' WHERE id = %L$q$, v_expense),
    'finance_actor_names', 'transaction_by_name can be edited on an existing expense');

  DELETE FROM event_expenses WHERE id = v_expense;
  DELETE FROM event_income WHERE id = v_income;
  DELETE FROM event_settlements WHERE id = v_settlement;
  DELETE FROM event_fund_allocations WHERE id = v_allocation;
  DELETE FROM events WHERE id = v_event;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
