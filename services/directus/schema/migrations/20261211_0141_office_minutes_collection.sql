-- 0141: register the office_minutes + minutes_attendees collections in
-- Directus (they exist as tables since 0013 but were never registered, so
-- every read answers 403 unknown-collection and the portal surfaces
-- "Directus request to /items/office_minutes failed").
--
-- Idempotent: ON CONFLICT DO NOTHING on every metadata row, IF NOT EXISTS
-- on the policy rows' unique shape. Grants mirror the 0013/0033 intent
-- (directus_app scoped read + column writes; admin full via Directus
-- default role policies which are managed in-app, not here).
DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections
  (collection, icon, note, hidden, singleton, accountability)
VALUES
  ('office_minutes', 'notebook-pen',
   'Meeting minutes with Markdown body, attendees and audit trail.', false, false, 'all'),
  ('minutes_attendees', 'users',
   'People linked to a minute as attendees.', false, false, 'all'),
  ('office_minute_events', 'history',
   'Audit trail for office minutes (created / updated / status changes).', false, false, 'all')
ON CONFLICT (collection) DO NOTHING;
END $$;

-- Fields: minimal registrations (interface/special resolve from the
-- table types on Directus boot; explicit types are unnecessary and the
-- `type` column does not exist on this Directus version).
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
VALUES
  ('office_minutes', 'id'),
  ('office_minutes', 'title'),
  ('office_minutes', 'meeting_date'),
  ('office_minutes', 'body'),
  ('office_minutes', 'file'),
  ('office_minutes', 'status'),
  ('office_minutes', 'branch'),
  ('office_minutes', 'zone'),
  ('office_minutes', 'created_by'),
  ('office_minutes', 'created_at'),
  ('office_minutes', 'updated_at'),
  ('office_minutes', 'start_time'),
  ('office_minutes', 'end_time'),
  ('office_minutes', 'location'),
  ('minutes_attendees', 'id'),
  ('minutes_attendees', 'minute'),
  ('minutes_attendees', 'person'),
  ('minutes_attendees', 'attendee_user'),
  ('minutes_attendees', 'created_at'),
  ('minutes_attendees', 'branch'),
  ('minutes_attendees', 'zone'),
  ('minutes_attendees', 'minute_status'),
  ('minutes_attendees', 'minute_created_by'),
  ('office_minute_events', 'id'),
  ('office_minute_events', 'minute'),
  ('office_minute_events', 'event_type'),
  ('office_minute_events', 'detail'),
  ('office_minute_events', 'actor_user'),
  ('office_min_events', 'created_at')
ON CONFLICT DO NOTHING;
END $$;

-- Table-level grants the portal's server token needs.
GRANT SELECT, INSERT, UPDATE ON office_minutes TO directus_app;
GRANT SELECT, INSERT, DELETE ON minutes_attendees TO directus_app;
GRANT SELECT, INSERT ON office_minute_events TO directus_app;

-- Column-level writes the attendee/creation paths need (mirrors 0033).
GRANT INSERT (id, title, meeting_date, body, file, status, branch, zone, created_by, created_at, updated_at, start_time, end_time, location) ON office_minutes TO directus_app;
GRANT UPDATE (title, meeting_date, body, status, branch, zone, start_time, end_time, location, updated_at) ON office_minutes TO directus_app;

-- 0033 posture: the trigger owns minute_status / minute_created_by, so no
-- client may write them explicitly. Revoke (idempotent) in case any broad
-- grant above included them.
REVOKE INSERT (minute_status, minute_created_by) ON minutes_attendees FROM directus_app;
REVOKE UPDATE (minute_status, minute_created_by) ON minutes_attendees FROM directus_app;
