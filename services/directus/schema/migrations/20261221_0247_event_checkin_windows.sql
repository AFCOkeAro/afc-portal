-- 0247: event and session check-in windows.
--
-- Operators can close check-in until a configured number of minutes before
-- the event starts, close session check-in after a configured number of
-- minutes from the session start, and drop ended sessions from check-in
-- pickers after a configured number of minutes after their end (except
-- sessions with requires_checkout, which stay for return logging).

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS checkin_opens_minutes_before integer,
  ADD COLUMN IF NOT EXISTS session_checkin_cutoff_minutes_after_start integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS session_list_hide_minutes_after_end integer NOT NULL DEFAULT 30;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_checkin_opens_minutes_before_check;
ALTER TABLE events ADD CONSTRAINT events_checkin_opens_minutes_before_check
  CHECK (
    checkin_opens_minutes_before IS NULL
    OR checkin_opens_minutes_before BETWEEN 0 AND 10080
  );

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_session_checkin_cutoff_minutes_after_start_check;
ALTER TABLE events ADD CONSTRAINT events_session_checkin_cutoff_minutes_after_start_check
  CHECK (session_checkin_cutoff_minutes_after_start BETWEEN 0 AND 1440);

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_session_list_hide_minutes_after_end_check;
ALTER TABLE events ADD CONSTRAINT events_session_list_hide_minutes_after_end_check
  CHECK (session_list_hide_minutes_after_end BETWEEN 0 AND 1440);

COMMENT ON COLUMN events.checkin_opens_minutes_before IS
  'AFC event check-in opens this many minutes before start_at; NULL = any time.';
COMMENT ON COLUMN events.session_checkin_cutoff_minutes_after_start IS
  'AFC session check-in closes this many minutes after the session start_time (return-scan sessions exempt).';
COMMENT ON COLUMN events.session_list_hide_minutes_after_end IS
  'AFC ended sessions leave check-in pickers this many minutes after end_time unless requires_checkout.';

GRANT SELECT (
  checkin_opens_minutes_before,
  session_checkin_cutoff_minutes_after_start,
  session_list_hide_minutes_after_end
), UPDATE (
  checkin_opens_minutes_before,
  session_checkin_cutoff_minutes_after_start,
  session_list_hide_minutes_after_end
) ON events TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261221_0247 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'events' AND field = 'checkin_opens_minutes_before'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'checkin_opens_minutes_before', 'input', NULL, true, false, 98, 'half',
       'Minutes before start_at when check-in opens; blank means any time.');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'events' AND field = 'session_checkin_cutoff_minutes_after_start'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'session_checkin_cutoff_minutes_after_start', 'input', NULL, true, false, 99, 'half',
       'Minutes after session start when check-in closes; return-scan sessions stay open.');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'events' AND field = 'session_list_hide_minutes_after_end'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'session_list_hide_minutes_after_end', 'input', NULL, true, false, 100, 'half',
       'Minutes after session end before hiding from check-in lists; requires_checkout exempt.');
  END IF;
END $$;
