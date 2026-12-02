-- 0094: blessing writer timestamps and generated ids (Phase 1 follow-up).
--
-- The blessings routes set created_at/updated_at explicitly, and Directus
-- includes the generated primary key in its INSERT column list. directus_app
-- held only the operational columns, so every blessing insert failed with
-- 42501 "permission denied for table blessings". Grant exactly the columns the
-- insert/update actually writes; the rest of the register keeps its existing
-- column grants.

GRANT INSERT (id, created_at, updated_at) ON blessings TO directus_app;
GRANT UPDATE (updated_at) ON blessings TO directus_app;
GRANT INSERT (id, created_at) ON blessing_events TO directus_app;
