-- Rollback 0240: drop the badge scanner scan trail and its Directus metadata.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'event_scan_events';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'event_scan_events';
  END IF;
END $$;

DROP TABLE IF EXISTS event_scan_events;
