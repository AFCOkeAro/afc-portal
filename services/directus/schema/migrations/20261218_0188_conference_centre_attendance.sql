-- 0188: Conference centre attendance sheet kind (board Dec 2026).
--
-- Conference centre attendance records Prayer (every first Saturday), AVS
-- and Conference with male/female totals only. It is a separate weekly
-- sheet kind, distinct from the Teacher's Conference kiosk check-in.
-- Extends the sheet kind and session type checks, adds the per-centre
-- Sunday-style uniqueness for the new kind. Idempotent.

ALTER TABLE attendance_sheets DROP CONSTRAINT IF EXISTS attendance_sheets_kind_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_kind_check
  CHECK (kind IN ('sunday', 'bible_study', 'special', 'conference_centre'));

CREATE UNIQUE INDEX IF NOT EXISTS attendance_sheets_conference_centre_unique
  ON attendance_sheets (branch, service_date) WHERE kind = 'conference_centre';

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
      'prayer_room', 'bible_study', 'conference_centre'
    ]));
END $$;

COMMENT ON TABLE attendance_sheets IS
  'Weekly attendance sheet per branch: Sunday services, Wednesday Bible Study, special program, or conference centre (Prayer first Saturday / AVS / Conference, male/female only). Counts live on attendance_counts via the sheet''s sessions.';
