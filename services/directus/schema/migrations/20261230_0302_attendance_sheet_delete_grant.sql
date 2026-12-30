-- 0302: grant DELETE on attendance_sheets to directus_app (Dec 2026).
--
-- The super-admin-only DELETE /api/attendance/sheets/:id route deletes a
-- saved attendance sheet after removing its linked sessions. The app identity
-- previously had SELECT/INSERT/UPDATE only, so the final sheet DELETE failed
-- with 42501 after sessions had already been removed. Grant DELETE only on the
-- sheet register (the route is the sole caller); child tables keep their own
-- cascade/delete grants. Idempotent. Rollback:
-- rollback/20261230_0302_attendance_sheet_delete_grant.down.sql

GRANT DELETE ON attendance_sheets TO directus_app;
