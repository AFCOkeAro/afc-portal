-- 0263: per-event Event Drive folders for internal planning files.
--
-- Event Drive is separate from participant/speaker Resources: each event
-- connects one or more Google Drive folders used for internal planning
-- (agenda, drafts, checklists, team collaboration). Access is controlled by
-- the event's staff scope OR an event collaborator granted the new `drive`
-- area (writable or read-only). Add `drive` to the collaborator area check.

CREATE TABLE IF NOT EXISTS event_drive_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event       uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  label       text NOT NULL CHECK (btrim(label) <> ''),
  folder_id   text NOT NULL CHECK (folder_id ~ '^[A-Za-z0-9_-]+$'),
  description text,
  sort_order  integer NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_drive_links_event_folder_uidx UNIQUE (event, folder_id)
);

COMMENT ON TABLE event_drive_links IS
  'Event Drive (0263): Google Drive planning folders connected to an event, separate from participant-facing event_resources.';

CREATE INDEX IF NOT EXISTS event_drive_links_event_idx
  ON event_drive_links (event, sort_order, label);

GRANT SELECT, INSERT, UPDATE, DELETE ON event_drive_links TO directus_app;
REVOKE ALL ON event_drive_links FROM PUBLIC;

ALTER TABLE event_collaborators
  DROP CONSTRAINT IF EXISTS event_collaborators_areas;
ALTER TABLE event_collaborators
  ADD CONSTRAINT event_collaborators_areas CHECK (
    jsonb_typeof(areas) = 'array'
    AND areas <@ '["details", "schedule", "speakers", "resources", "budget", "registration", "announcements", "drive"]'::jsonb
  );

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_drive_links', 'folder-sync',
     'Google Drive planning folders connected to each event (0263).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('event_drive_links', 'id'),
      ('event_drive_links', 'event'),
      ('event_drive_links', 'label'),
      ('event_drive_links', 'folder_id'),
      ('event_drive_links', 'description'),
      ('event_drive_links', 'sort_order'),
      ('event_drive_links', 'active'),
      ('event_drive_links', 'created_by'),
      ('event_drive_links', 'created_at'),
      ('event_drive_links', 'updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
