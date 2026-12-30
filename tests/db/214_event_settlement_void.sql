-- Suite 214: event settlement soft-delete columns (0300).

\i services/directus/schema/migrations/20261230_0300_event_settlement_void.sql
\i services/directus/schema/migrations/20261230_0300_event_settlement_void.sql

DO $$
DECLARE
  v_event uuid;
  v_settlement uuid;
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_settlements'
        AND column_name IN ('voided_at', 'voided_by', 'void_reason')) = 3,
    'settlement_void', 'event_settlements carries voided_at, voided_by and void_reason');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_settlements', 'voided_at', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_settlements', 'voided_by', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_settlements', 'void_reason', 'UPDATE'),
    'settlement_void', 'directus_app can delete/void and audit a retirement row');

  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'event_settlements', 'DELETE'),
    'settlement_void', 'event_settlements remains soft-delete only with no DELETE grant');

  INSERT INTO events (title, start_at, end_at)
    VALUES ('Settlement Void Probe', now(), now())
    RETURNING id INTO v_event;
  INSERT INTO event_settlements (event, retired_to, retired_to_label, amount, retired_on)
    VALUES (v_event, 'parent_church', 'Parent church account', 25, CURRENT_DATE)
    RETURNING id INTO v_settlement;

  PERFORM test_support.assert_not_raises('directus_app',
    format($q$UPDATE event_settlements
              SET voided_at = now(), voided_by = gen_random_uuid(),
                  void_reason = 'moved to departmental return income', updated_at = now()
              WHERE id = %L$q$, v_settlement),
    'settlement_void', 'directus_app can soft-delete a retirement row');

  UPDATE event_settlements
  SET voided_at = now(), voided_by = gen_random_uuid(),
      void_reason = 'moved to departmental return income'
  WHERE id = v_settlement;
  PERFORM test_support.assert_true(
    (SELECT void_reason FROM event_settlements WHERE id = v_settlement)
      = 'moved to departmental return income',
    'settlement_void', 'void reason is stored on the settlement row');

  DELETE FROM event_settlements WHERE id = v_settlement;
  DELETE FROM events WHERE id = v_event;
END $$;

\i services/directus/schema/migrations/rollback/20261230_0300_event_settlement_void.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'event_settlements'
        AND column_name IN ('voided_at', 'voided_by', 'void_reason')
    ),
    'settlement_void', 'rollback removes the settlement void columns');
END $$;

\i services/directus/schema/migrations/20261230_0300_event_settlement_void.sql
