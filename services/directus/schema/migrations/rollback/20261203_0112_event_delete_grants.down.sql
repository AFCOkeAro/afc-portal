-- Roll back the event-delete grants. The route keeps working only while the
-- grants exist, so reversing this migration disables hard deletes again (the
-- event is still cancellable).
REVOKE DELETE ON attendance_sessions FROM directus_app;
REVOKE DELETE ON event_budgets FROM directus_app;
REVOKE DELETE ON events FROM directus_app;
