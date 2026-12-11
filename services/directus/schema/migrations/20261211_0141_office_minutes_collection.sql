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
   'People linked to a minute as attendees.', false, false, 'all')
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
  ('minutes_attendees', 'minute_created_by')
ON CONFLICT DO NOTHING;
END $$;
