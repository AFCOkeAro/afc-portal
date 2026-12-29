-- 0240: badge scanner scan log for the Telegram mini app (board Dec 2026).
--
-- Registration assistants can scan attendee badge QR codes from Telegram
-- without creating a kiosk device. Every scan attempt is appended here with
-- the scanner's name/role and timestamp so the desk has a table of who
-- scanned whom and when. The registration row itself stays the current-state
-- check-in record; this table is the chronological scan trail. The event and
-- registration ids are bare uuids (no FK), matching attendance_session_events
-- (0235) so the events/registrations rebuild suite can drop and recreate the
-- registers without parking another constraint. Idempotent.

CREATE TABLE IF NOT EXISTS event_scan_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event           uuid NOT NULL,
  registration    uuid,
  person          uuid,
  ticket_code     text,
  attendee_name   text,
  result          text NOT NULL CHECK (result IN (
                    'checked_in',
                    'already_checked_in',
                    'not_found',
                    'ambiguous',
                    'cancelled',
                    'refused',
                    'error'
                  )),
  detail          jsonb NOT NULL DEFAULT '{}'::jsonb,
  scanned_by      uuid,
  scanned_by_name text,
  scanned_by_role text,
  source          text NOT NULL DEFAULT 'telegram'
                    CHECK (source IN ('telegram', 'staff', 'kiosk', 'system')),
  scanned_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_scan_events_event_time_idx
  ON event_scan_events (event, scanned_at DESC);
CREATE INDEX IF NOT EXISTS event_scan_events_scanner_time_idx
  ON event_scan_events (scanned_by, scanned_at DESC)
  WHERE scanned_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS event_scan_events_registration_idx
  ON event_scan_events (registration, scanned_at DESC)
  WHERE registration IS NOT NULL;

COMMENT ON TABLE event_scan_events IS
  'Append-only chronological trail of badge scanner check-ins (0240): scanner name/role, attendee, result and timestamp.';

GRANT SELECT, INSERT ON event_scan_events TO directus_app;
REVOKE ALL ON event_scan_events FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_scan_events', 'qr-code',
     'Badge scanner scan trail for event check-in (0240).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('event_scan_events', 'id'),
      ('event_scan_events', 'event'),
      ('event_scan_events', 'registration'),
      ('event_scan_events', 'person'),
      ('event_scan_events', 'ticket_code'),
      ('event_scan_events', 'attendee_name'),
      ('event_scan_events', 'result'),
      ('event_scan_events', 'detail'),
      ('event_scan_events', 'scanned_by'),
      ('event_scan_events', 'scanned_by_name'),
      ('event_scan_events', 'scanned_by_role'),
      ('event_scan_events', 'source'),
      ('event_scan_events', 'scanned_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
