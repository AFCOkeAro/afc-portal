-- 0161: attendance_sessions session_type widened for weekly sheets.
--
-- Weekly sheets (0152/0160) introduce prayer_room (own section) and
-- bible_study (per-centre Wednesday) session types; the AFC-era check
-- rejected both with 23514 on first save. Add them, keeping every
-- legacy value. Dashboard/report church-attendance reads exclude these
-- two types in the portal query layer (prayer counts are a subset of
-- Sunday School; Bible Study is Wednesday, not Sunday attendance).
-- Idempotent.

DO $$
BEGIN
  IF to_regclass('public.attendance_sessions') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE attendance_sessions
    DROP CONSTRAINT IF EXISTS attendance_sessions_session_type_check;
  ALTER TABLE attendance_sessions
    ADD CONSTRAINT attendance_sessions_session_type_check
    CHECK (session_type = ANY (ARRAY[
      'sunday_school', 'elementary', 'devotional', 'youth_service',
      'revival_service', 'sunday_service', 'midweek', 'event', 'camp',
      'department', 'special', 'breakout', 'panel', 'talk', 'q_and_a',
      'workshop', 'worship', 'other', 'article_review', 'interactive',
      'prayer_session', 'keynote', 'movie',
      'prayer_room', 'bible_study'
    ]));
END $$;
