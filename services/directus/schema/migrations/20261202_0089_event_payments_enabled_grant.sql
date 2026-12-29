-- 0089: event payments_enabled write grant (owner bug report 2026-12-02).
--
-- The event edit form always sends payments_enabled through toEventPayload.
-- The column exists but the directus_app UPDATE/INSERT grant list from 0021
-- predates it, so every staff event edit failed at the data layer with a
-- generic Directus request error. Grant the column explicitly.

GRANT INSERT (payments_enabled) ON events TO directus_app;
GRANT UPDATE (payments_enabled) ON events TO directus_app;
