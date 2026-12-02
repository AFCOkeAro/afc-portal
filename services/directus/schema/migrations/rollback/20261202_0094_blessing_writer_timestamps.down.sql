REVOKE INSERT (id, created_at, updated_at) ON blessings FROM directus_app;
REVOKE UPDATE (updated_at) ON blessings FROM directus_app;
REVOKE INSERT (id, created_at) ON blessing_events FROM directus_app;
