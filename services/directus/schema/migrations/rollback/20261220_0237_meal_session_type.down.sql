-- rollback/20261220_0237_meal_session_type.down.sql
DO $$
BEGIN
  IF to_regclass('public.attendance_sessions') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM attendance_sessions WHERE session_type = 'meal') THEN
      RAISE EXCEPTION 'refusing to remove the meal session type while meal sessions exist';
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
        'prayer_room', 'bible_study', 'conference_centre'
      ]));
  END IF;
END $$;
