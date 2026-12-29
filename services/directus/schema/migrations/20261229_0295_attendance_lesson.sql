-- 0295: Sunday School lesson number and title on attendance sessions.
--
-- Mirror preacher_name/sermon_topic (0293) so the weekly capture, print sheet,
-- summary image and Telegram notification can show the Sunday School lesson.
-- Idempotent. Rollback: rollback/20261229_0295_attendance_lesson.down.sql

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS lesson_number text,
  ADD COLUMN IF NOT EXISTS lesson_title text;

COMMENT ON COLUMN attendance_sessions.lesson_number IS
  'Sunday School lesson number for Adult/Elementary/Afternoon Sunday School (0295).';
COMMENT ON COLUMN attendance_sessions.lesson_title IS
  'Sunday School lesson title/theme for Adult/Elementary/Afternoon Sunday School (0295).';

GRANT SELECT (lesson_number, lesson_title),
      INSERT (lesson_number, lesson_title),
      UPDATE (lesson_number, lesson_title)
  ON attendance_sessions TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'attendance_sessions', v.field
  FROM (VALUES ('lesson_number'), ('lesson_title')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = 'attendance_sessions' AND df.field = v.field
  );
END $$;
