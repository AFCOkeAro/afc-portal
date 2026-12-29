-- 0237: meal session type for event food/meal attendance tracking.
--
-- Event schedule sessions already double as per-session check-in registers.
-- Adding 'meal' lets operators create sessions such as Breakfast, Lunch and
-- Dinner; checking in against each session records who took that meal.
-- Idempotent; keeps every existing session type.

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
      'prayer_room', 'bible_study', 'conference_centre', 'meal'
    ]));
END $$;
