-- Rollback for 0137: kiosk session-list scope per event.
--
-- Drops the scope column and its check; the Directus field row goes with it.
-- No data migration stood behind this column (default-only), so nothing is
-- stranded by the drop.

DELETE FROM directus_fields WHERE collection = 'events' AND field = 'kiosk_session_scope';

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_kiosk_session_scope_check;
ALTER TABLE events DROP COLUMN IF EXISTS kiosk_session_scope;
