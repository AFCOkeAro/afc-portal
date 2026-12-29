-- 0100: recurring event series.
--
-- A recurring event is a parent row (`is_series = true`) plus one ordinary
-- event row per occurrence. The parent is a container for the series; the
-- occurrences are what the public sees, what feedback attaches to, and what
-- attendance/minutes/reports already work against.
--
-- `registration_mode = 'none'` is a real event mode: there is no registration
-- list, but public feedback and attendance/minutes still apply.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS series_id uuid REFERENCES events(id) ON DELETE SET NULL;
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS is_series boolean NOT NULL DEFAULT false;
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS recurrence text NOT NULL DEFAULT 'none';
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS recurrence_until date;
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS registration_mode text NOT NULL DEFAULT 'list';
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS feedback_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_recurrence_check;
ALTER TABLE events ADD CONSTRAINT events_recurrence_check
  CHECK (recurrence IN ('none', 'weekly', 'monthly'));

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_registration_mode_check;
ALTER TABLE events ADD CONSTRAINT events_registration_mode_check
  CHECK (registration_mode IN ('list', 'none'));

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_recurrence_until_check;
ALTER TABLE events ADD CONSTRAINT events_recurrence_until_check
  CHECK (recurrence = 'none' OR recurrence_until IS NOT NULL);

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_series_shape_check;
ALTER TABLE events ADD CONSTRAINT events_series_shape_check
  CHECK ((is_series AND series_id IS NULL) OR (NOT is_series));

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_no_registration_closed_check;
ALTER TABLE events ADD CONSTRAINT events_no_registration_closed_check
  CHECK (registration_mode <> 'none' OR registration_open = false);

CREATE INDEX IF NOT EXISTS events_series_idx
  ON events (series_id) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_is_series_idx
  ON events (is_series, start_at);

GRANT INSERT (series_id, is_series, recurrence, recurrence_until,
              registration_mode, feedback_enabled) ON events TO directus_app;
GRANT UPDATE (series_id, is_series, recurrence, recurrence_until,
              registration_mode, feedback_enabled) ON events TO directus_app;
