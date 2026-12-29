-- Suite: attendance/outreach redesign (migration 0291).
DO $$
DECLARE
  v_branch uuid;
  v_location uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'attendance_sheets'
        AND column_name IN ('cost_breakdown','total_cost','approval_status','blessings_updated_at')
      GROUP BY table_name HAVING count(*) = 4
    ),
    'batch120', '0291 adds cost and approval columns on attendance_sheets');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'attendance_sessions'
        AND column_name = 'young_people_service'
    ),
    'batch120', '0291 adds young_people_service to attendance_sessions');
  PERFORM test_support.assert_true(
    to_regclass('public.outreach_weekly_reports') IS NOT NULL,
    'batch120', '0291 creates outreach_weekly_reports');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.outreach_weekly_reports', 'SELECT')
    AND has_column_privilege('directus_app', 'public.outreach_weekly_reports', 'challenges', 'INSERT')
    AND has_column_privilege('directus_app', 'public.outreach_weekly_reports', 'victories', 'UPDATE'),
    'batch120', 'directus_app has outreach weekly report grants');
  SELECT id INTO v_branch FROM branches LIMIT 1;
  v_location := gen_random_uuid();
  INSERT INTO outreach_weekly_reports (location, branch, week_start, visited, nothing_to_report)
    VALUES (v_location, v_branch, '2026-12-28', true, true);
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM outreach_weekly_reports WHERE week_start = '2026-12-28' AND nothing_to_report) = 1,
    'batch120', 'visited-nothing-to-report weekly report stores');
  DELETE FROM outreach_weekly_reports WHERE location = v_location;
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'attendance_sheets'::regclass
        AND conname = 'attendance_sheets_cost_breakdown_check'
    ),
    'batch120', 'cost breakdown object check exists');
END $$;
