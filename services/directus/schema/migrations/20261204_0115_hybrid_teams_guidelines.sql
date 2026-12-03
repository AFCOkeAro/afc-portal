-- 0115: hybrid events, per-session join links, teams and event guidelines.
--
-- Hybrid = venue + online. A hybrid event keeps its location/capacity and
-- also carries a meeting link. When the programme has breakouts, each session
-- can carry its own join_url; a single-hall event just uses events.meeting_link.
--
-- Teams are created after registration so participants can be grouped by
-- colour (precious-stone names) for bonding. A participant has one team; the
-- team carries the display colour and a mixed/male/female scope.
--
-- Event guidelines are public text + a link. The registration page shows the
-- summary bullets and requires acceptance before submission.

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_event_mode_check;
ALTER TABLE events
  ADD CONSTRAINT events_event_mode_check
  CHECK (event_mode = ANY (ARRAY['physical', 'virtual', 'hybrid']::text[]));

ALTER TABLE events ADD COLUMN IF NOT EXISTS guidelines_url text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS guidelines_summary text;

ALTER TABLE attendance_sessions ADD COLUMN IF NOT EXISTS join_url text;

CREATE TABLE IF NOT EXISTS event_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name text NOT NULL,
  color_name text,
  color_hex text,
  gender_scope text NOT NULL DEFAULT 'mixed'
    CHECK (gender_scope IN ('mixed', 'male', 'female')),
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS event_teams_event_name_idx
  ON event_teams (event, lower(name));

ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS team uuid
  REFERENCES event_teams(id) ON DELETE SET NULL;
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS team_assigned_at timestamptz;
CREATE INDEX IF NOT EXISTS event_registrations_team_idx
  ON event_registrations (team) WHERE team IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON event_teams TO directus_app;
GRANT INSERT (guidelines_url, guidelines_summary) ON events TO directus_app;
GRANT UPDATE (guidelines_url, guidelines_summary) ON events TO directus_app;
GRANT INSERT (join_url) ON attendance_sessions TO directus_app;
GRANT UPDATE (join_url) ON attendance_sessions TO directus_app;
GRANT UPDATE (team, team_assigned_at) ON event_registrations TO directus_app;
GRANT SELECT (team, team_assigned_at) ON event_registrations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0115 Directus metadata: Directus tables not present.';
    RETURN;
  END IF;

  INSERT INTO directus_collections
    (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_teams', 'users-round',
     'AFC team allocation: name, precious-stone colour and gender scope.',
     true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'events' AND field = 'guidelines_url'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'guidelines_url', 'input', '{}'::jsonb, false, false, 32, 'half',
       'Public link to the event guidelines.'),
      ('events', 'guidelines_summary', 'input-multiline', '{}'::jsonb, false, false, 33, 'full',
       'Short guideline bullets shown before registration.'),
      ('attendance_sessions', 'join_url', 'input', '{}'::jsonb, false, false, 34, 'half',
       'Hybrid breakout join link; empty for a single-hall event.'),
      ('event_registrations', 'team', 'select-dropdown-m2o', '{}'::jsonb, false, false, 65, 'half',
       'Assigned event team.'),
      ('event_registrations', 'team_assigned_at', 'datetime', '{}'::jsonb, true, true, 66, 'half',
       'When the team was assigned.');
  END IF;
END $$;
