-- 0256: event announcements for attendees + Telegram feedback source (Dec 2026).
--
-- Event organisers/announcement managers publish live attendee updates (next
-- session starting, meal is ready, etc.) per event. Announcements are scoped
-- to an event (participant attendees read only events they are registered for
-- through the Telegram mini app). Also widens event_feedback.source to accept
-- 'telegram' (the mini-app feedback route has always written that value), and
-- adds the 'announcements' event collaborator area for publishing.

CREATE TABLE IF NOT EXISTS event_announcements (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event         uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  title         text,
  body          text NOT NULL,
  category      text NOT NULL DEFAULT 'update'
                  CHECK (category IN ('update', 'session', 'meal', 'urgent', 'general')),
  pinned        boolean NOT NULL DEFAULT false,
  is_active     boolean NOT NULL DEFAULT true,
  published_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_announcements_title_check
    CHECK (title IS NULL OR char_length(btrim(title)) BETWEEN 1 AND 160),
  CONSTRAINT event_announcements_body_check
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000)
);

COMMENT ON TABLE event_announcements IS
  'Live attendee updates per event (0256): presenter/registration staff publish next-session, meal and urgent notices; Telegram attendees read them for their registered events.';

CREATE INDEX IF NOT EXISTS event_announcements_event_publish_idx
  ON event_announcements (event, pinned DESC, published_at DESC);
CREATE INDEX IF NOT EXISTS event_announcements_active_idx
  ON event_announcements (event, is_active, published_at DESC);

ALTER TABLE event_feedback
  DROP CONSTRAINT IF EXISTS event_feedback_source_check;
ALTER TABLE event_feedback
  ADD CONSTRAINT event_feedback_source_check
  CHECK (source IN ('form', 'whatsapp', 'telegram'));

ALTER TABLE event_collaborators
  DROP CONSTRAINT IF EXISTS event_collaborators_areas;
ALTER TABLE event_collaborators
  ADD CONSTRAINT event_collaborators_areas CHECK (
    jsonb_typeof(areas) = 'array'
    AND areas <@ '["details", "schedule", "speakers", "resources", "budget", "registration", "announcements"]'::jsonb
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON event_announcements TO directus_app;
REVOKE ALL ON event_announcements FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_announcements', 'campaign',
     'Live event announcements for Telegram attendees (0256).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('event_announcements', 'id'),
      ('event_announcements', 'event'),
      ('event_announcements', 'title'),
      ('event_announcements', 'body'),
      ('event_announcements', 'category'),
      ('event_announcements', 'pinned'),
      ('event_announcements', 'is_active'),
      ('event_announcements', 'published_at'),
      ('event_announcements', 'expires_at'),
      ('event_announcements', 'created_by'),
      ('event_announcements', 'created_at'),
      ('event_announcements', 'updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
