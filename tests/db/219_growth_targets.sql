-- Suite 219: branch yearly growth targets (0316).

\i services/directus/schema/migrations/20270101_0316_growth_targets.sql
\i services/directus/schema/migrations/20270101_0316_growth_targets.sql

DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'growth_targets'
    ),
    'growth_targets', 'growth_targets table exists');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'growth_targets', 'SELECT')
    AND has_table_privilege('directus_app', 'growth_targets', 'INSERT')
    AND has_table_privilege('directus_app', 'growth_targets', 'UPDATE')
    AND has_table_privilege('directus_app', 'growth_targets', 'DELETE'),
    'growth_targets', 'directus_app can read and write growth targets');

  INSERT INTO areas (name, code) VALUES ('Growth Target Area', 'TEST-GT-AREA') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area, 'Growth Target Zone', 'TEST-GT-ZONE') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code)
    VALUES (v_zone, v_area, 'Growth Target Branch', 'TEST-GT-BR') RETURNING id INTO v_branch;

  INSERT INTO growth_targets
    (branch, year, attendance_target, newcomers_target, blessings_target, special_program_attendance_target)
    VALUES (v_branch, 2027, 5000, 250, 600, 1200)
    RETURNING id INTO v_id;

  PERFORM test_support.assert_true(
    (SELECT attendance_target = 5000 AND newcomers_target = 250 AND blessings_target = 600
            AND special_program_attendance_target = 1200
       FROM growth_targets WHERE id = v_id),
    'growth_targets', 'growth target metrics store integers');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO growth_targets (branch, year) VALUES (''' || v_branch || ''', 2027)',
    '23505', 'growth_targets', 'one target row per branch and year');

  PERFORM test_support.assert_raises(NULL,
    'UPDATE growth_targets SET attendance_target = -1 WHERE id = ''' || v_id || '''',
    '23514', 'growth_targets', 'negative targets refused');

  DELETE FROM growth_targets WHERE id = v_id;
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM growth_targets WHERE branch = v_branch),
    'growth_targets', 'target rows can be removed');

  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
