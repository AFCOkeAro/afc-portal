-- 0116: event planning minutes.
--
-- Planning has two sub-tabs: Minutes and Tasks. Minutes are Markdown text so
-- the secretary can type headings and action items naturally. A later action
-- parses the `- [ ]` lines into tasks with due date, priority, assignee and a
-- block reason.
CREATE TABLE IF NOT EXISTS event_minutes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (btrim(title) <> ''),
  meeting_date date NOT NULL,
  body_markdown text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_minutes_event_date_idx
  ON event_minutes (event, meeting_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON event_minutes TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections
    (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_minutes', 'notebook-pen',
     'Markdown planning minutes for one programme.', true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
END $$;
