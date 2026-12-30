-- Rollback for 0302_attendance_sheet_delete_grant.sql.
REVOKE DELETE ON attendance_sheets FROM directus_app;
