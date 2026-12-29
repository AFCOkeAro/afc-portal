-- Rollback for 0089: remove the explicit payments_enabled write grant.
REVOKE INSERT (payments_enabled) ON events FROM directus_app;
REVOKE UPDATE (payments_enabled) ON events FROM directus_app;
