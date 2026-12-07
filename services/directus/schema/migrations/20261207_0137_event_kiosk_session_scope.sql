-- 0137: kiosk session-list scope per event.
--
-- The kiosk check-in asks the attendee to pick a session. Operators choose
-- how wide that list is: today only, today with an upcoming fallback, or
-- all upcoming sessions. Default preserves the shipped behaviour (today,
-- else upcoming).

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS kiosk_session_scope text NOT NULL DEFAULT 'today_or_upcoming';

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_kiosk_session_scope_check;
ALTER TABLE events ADD CONSTRAINT events_kiosk_session_scope_check
  CHECK (kiosk_session_scope IN ('today', 'today_or_upcoming', 'all_upcoming'));

COMMENT ON COLUMN events.kiosk_session_scope IS
  'AFC kiosk session picker scope: which sessions the kiosk offers for self check-in.';

GRANT SELECT (kiosk_session_scope), UPDATE (kiosk_session_scope)
  ON events TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261207_0137 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'events' AND field = 'kiosk_session_scope'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'kiosk_session_scope', 'select-dropdown', '{"choices":[{"text":"Today only","value":"today"},{"text":"Today, else upcoming","value":"today_or_upcoming"},{"text":"All upcoming sessions","value":"all_upcoming"}]}'::jsonb,
       true, false, 97, 'half',
       'AFC kiosk session picker scope.');
  END IF;
END $$;
