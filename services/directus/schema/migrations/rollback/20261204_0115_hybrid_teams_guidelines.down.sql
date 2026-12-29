-- Reversing 0115 removes hybrid mode, session links, guidelines and teams.
-- Refuse when the data would be lost: hybrid events, assigned teams or team
-- rows are a deliberate board choice, not a failed migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM events WHERE event_mode = 'hybrid') THEN
    RAISE EXCEPTION 'refusing to roll back 0115: hybrid events exist; take a verified copy first';
  END IF;
  IF EXISTS (SELECT 1 FROM event_registrations WHERE team IS NOT NULL) THEN
    RAISE EXCEPTION 'refusing to roll back 0115: participants are assigned to teams';
  END IF;
  IF to_regclass('public.event_teams') IS NOT NULL
     AND EXISTS (SELECT 1 FROM event_teams) THEN
    RAISE EXCEPTION 'refusing to roll back 0115: event teams exist';
  END IF;
END $$;

DROP INDEX IF EXISTS event_registrations_team_idx;
ALTER TABLE event_registrations DROP COLUMN IF EXISTS team_assigned_at;
ALTER TABLE event_registrations DROP COLUMN IF EXISTS team;
DROP TABLE IF EXISTS event_teams;
ALTER TABLE attendance_sessions DROP COLUMN IF EXISTS join_url;
ALTER TABLE events DROP COLUMN IF EXISTS guidelines_summary;
ALTER TABLE events DROP COLUMN IF EXISTS guidelines_url;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_event_mode_check;
ALTER TABLE events
  ADD CONSTRAINT events_event_mode_check
  CHECK (event_mode = ANY (ARRAY['physical', 'virtual']::text[]));
