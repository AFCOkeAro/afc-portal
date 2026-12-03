-- 0108: physical vs virtual events (owner request 2026-12-03).
--
-- A virtual event has no seat count and no venue; it carries a meeting link
-- instead. Physical events keep the existing behaviour. The API clears
-- capacity/location/address for virtual events even if a stale client sends
-- them.

ALTER TABLE events ADD COLUMN IF NOT EXISTS event_mode text NOT NULL DEFAULT 'physical';
ALTER TABLE events ADD COLUMN IF NOT EXISTS meeting_link text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'events_event_mode_check'
  ) THEN
    ALTER TABLE events
      ADD CONSTRAINT events_event_mode_check
      CHECK (event_mode IN ('physical', 'virtual'));
  END IF;
END $$;

COMMENT ON COLUMN events.event_mode IS
  'AFC-1369: physical (venue/capacity) or virtual (meeting link, no seats).';
COMMENT ON COLUMN events.meeting_link IS
  'AFC-1369: virtual meeting URL; null for physical events.';

GRANT SELECT, INSERT, UPDATE (event_mode, meeting_link) ON events TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261203_0108 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields WHERE collection = 'events' AND field = 'event_mode'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'event_mode', 'select-dropdown', '{}'::jsonb, false, false, 31, 'half',
       'physical or virtual');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields WHERE collection = 'events' AND field = 'meeting_link'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'meeting_link', 'input', '{}'::jsonb, false, false, 32, 'half',
       'Virtual meeting URL. Required when event_mode is virtual.');
  END IF;
END $$;
