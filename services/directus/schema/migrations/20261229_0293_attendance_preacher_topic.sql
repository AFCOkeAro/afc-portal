-- 0293: preacher name and sermon topic on attendance sessions (Devotional/Revival).
--
-- attendance_sessions already carries session metadata; add preacher_name and
-- sermon_topic so the weekly capture, print report and Telegram summary can
-- show who preached and the topic. Idempotent.
-- Rollback: rollback/20261229_0293_attendance_preacher_topic.down.sql

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS preacher_name text,
  ADD COLUMN IF NOT EXISTS sermon_topic text;

COMMENT ON COLUMN attendance_sessions.preacher_name IS
  'Preacher/minister name for Devotional and Revival attendance (0293).';
COMMENT ON COLUMN attendance_sessions.sermon_topic IS
  'Sermon topic/theme for Devotional and Revival attendance (0293).';

GRANT SELECT (preacher_name, sermon_topic),
      INSERT (preacher_name, sermon_topic),
      UPDATE (preacher_name, sermon_topic)
  ON attendance_sessions TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'attendance_sessions', v.field
  FROM (VALUES ('preacher_name'), ('sermon_topic')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = 'attendance_sessions' AND df.field = v.field
  );
END $$;
