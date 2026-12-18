\i services/directus/schema/migrations/20261218_0204_event_branch_feedback_unit_reports.sql

DO $$
DECLARE v_area uuid; v_zone uuid; v_branch uuid; v_event uuid; v_report uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM feedback_templates, jsonb_array_elements(questions) q
      WHERE name = 'Retreat feedback' AND q->>'type' = 'branch' AND q->>'key' = 'branch'
    ),
    'event_branch_feedback', 'Retreat template has a branch selector question');
  PERFORM test_support.assert_true(
    (SELECT pg_get_constraintdef(oid) LIKE '%department%'
       FROM pg_constraint
      WHERE conrelid = 'public.event_unit_reports'::regclass
        AND conname = 'event_unit_reports_level_check'),
    'event_branch_feedback', 'unit reports level constraint includes department');
  INSERT INTO areas (name, code) VALUES ('Test 0204 Area','TEST-0204') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test 0204 Zone','TEST-0204Z') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test 0204 Branch','TEST-0204B') RETURNING id INTO v_branch;
  INSERT INTO events (title, event_type, event_mode, start_at, end_at, status, visibility)
    VALUES ('Test 0204 Event','service','physical',now(),now()+interval '1 hour','draft','internal')
    RETURNING id INTO v_event;
  INSERT INTO event_unit_reports (event, day, level, unit_id, unit_key, unit_label)
    VALUES (v_event, current_date, 'department', v_branch, v_branch::text, 'Test Department')
    RETURNING id INTO v_report;
  PERFORM test_support.assert_true(
    (SELECT level='department' FROM event_unit_reports WHERE id=v_report),
    'event_branch_feedback', 'department unit report writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_unit_reports (event, day, level, unit_key, unit_label) VALUES ('''||v_event||''', current_date, ''teleported'', ''x'', ''Bad'')',
    '23514', 'event_branch_feedback', 'unknown unit report level refused');
  DELETE FROM event_unit_reports WHERE id=v_report;
  DELETE FROM events WHERE id=v_event;
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
