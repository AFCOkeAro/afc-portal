-- Suite 211: event income soft-void columns (0297).

\i services/directus/schema/migrations/20261230_0297_event_income_void.sql
\i services/directus/schema/migrations/20261230_0297_event_income_void.sql

DO $$
DECLARE
  v_event uuid;
  v_income uuid;
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_income'
        AND column_name IN ('voided_at', 'voided_by', 'void_reason')) = 3,
    'income_void', 'event_income carries voided_at, voided_by and void_reason');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_income', 'voided_at', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_income', 'voided_by', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_income', 'void_reason', 'UPDATE'),
    'income_void', 'directus_app can void and audit an income row');

  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'event_income', 'DELETE'),
    'income_void', 'event_income remains append-only with no DELETE grant');

  INSERT INTO events (title, start_at, end_at)
    VALUES ('Income Void Probe', now(), now())
    RETURNING id INTO v_event;
  INSERT INTO event_income (event, source, amount, received_on)
    VALUES (v_event, 'offering', 25, CURRENT_DATE)
    RETURNING id INTO v_income;

  PERFORM test_support.assert_not_raises('directus_app',
    format($q$UPDATE event_income
              SET voided_at = now(), voided_by = gen_random_uuid(),
                  void_reason = 'duplicate entry', updated_at = now()
              WHERE id = %L$q$, v_income),
    'income_void', 'directus_app can soft-void an income row');

  UPDATE event_income
  SET voided_at = now(), voided_by = gen_random_uuid(), void_reason = 'duplicate entry'
  WHERE id = v_income;
  PERFORM test_support.assert_true(
    (SELECT void_reason FROM event_income WHERE id = v_income) = 'duplicate entry',
    'income_void', 'void reason is stored on the row');

  DELETE FROM event_income WHERE id = v_income;
  DELETE FROM events WHERE id = v_event;
END $$;

\i services/directus/schema/migrations/rollback/20261230_0297_event_income_void.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_income'
        AND column_name IN ('voided_at', 'voided_by', 'void_reason')
    ),
    'income_void', 'rollback removes the void columns');
END $$;

\i services/directus/schema/migrations/20261230_0297_event_income_void.sql
