-- Suite 113: branch attendance kiosk (0114).
\i services/directus/schema/migrations/20261203_0114_branch_attendance_kiosk.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    pg_get_constraintdef((
      SELECT oid FROM pg_constraint WHERE conname = 'attendance_counts_category_check'
    )) LIKE '%newcomers%',
    'branch-kiosk', '113.1: attendance_counts accepts the newcomers category');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'branch_attendance_codes'
    ),
    'branch-kiosk', '113.1: the kiosk code table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'branch_attendance_codes', 'SELECT')
      AND has_table_privilege('directus_app', 'branch_attendance_codes', 'INSERT')
      AND has_table_privilege('directus_app', 'branch_attendance_codes', 'UPDATE'),
    'branch-kiosk', '113.1: the app can read, mint and mark codes used');
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'branch_attendance_codes', 'DELETE'),
    'branch-kiosk', '113.1: codes are expired, not deleted');

  PERFORM test_support.assert_equals(
    (SELECT approval_status FROM message_templates WHERE key = 'branch_attendance_wa'),
    'pending_provider', 'branch-kiosk',
    '113.2: the WhatsApp reminder template starts pending');
  PERFORM test_support.assert_equals(
    (SELECT provider_template_id FROM message_templates WHERE key = 'branch_attendance_wa'),
    'afc_branch_attendance_v1', 'branch-kiosk',
    '113.2: the pending row carries the submitted template name');
END
$$;
