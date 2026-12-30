-- Suite 216: attendance sheet delete grant for super-admin delete route (0302).

\i services/directus/schema/migrations/20261230_0302_attendance_sheet_delete_grant.sql
\i services/directus/schema/migrations/20261230_0302_attendance_sheet_delete_grant.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.attendance_sheets', 'DELETE'),
    'attendance_sheet_delete', 'directus_app can DELETE saved attendance sheets');
END $$;

\i services/directus/schema/migrations/rollback/20261230_0302_attendance_sheet_delete_grant.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'public.attendance_sheets', 'DELETE'),
    'attendance_sheet_delete', 'rollback removes the attendance sheet DELETE grant');
END $$;

\i services/directus/schema/migrations/20261230_0302_attendance_sheet_delete_grant.sql
