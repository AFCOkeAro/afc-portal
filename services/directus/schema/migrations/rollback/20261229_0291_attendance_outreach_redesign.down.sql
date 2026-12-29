-- Rollback for 0291 attendance/outreach redesign.
-- Refuses while outreach weekly report rows exist, because dropping the table
-- destroys secretary-submitted evidence that has no backup elsewhere.
DO $$
BEGIN
  IF to_regclass('public.outreach_weekly_reports') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM outreach_weekly_reports) THEN
      RAISE EXCEPTION
        'refusing to roll back 0291: outreach_weekly_reports holds rows; export them first.'
        USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS outreach_weekly_reports;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_approval_status_check,
  DROP CONSTRAINT IF EXISTS attendance_sheets_total_cost_check,
  DROP CONSTRAINT IF EXISTS attendance_sheets_cost_breakdown_check;

ALTER TABLE attendance_sheets
  DROP COLUMN IF EXISTS blessings_updated_at,
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS approved_by,
  DROP COLUMN IF EXISTS approval_note,
  DROP COLUMN IF EXISTS approval_status,
  DROP COLUMN IF EXISTS total_cost,
  DROP COLUMN IF EXISTS cost_breakdown;

ALTER TABLE attendance_sessions
  DROP COLUMN IF EXISTS young_people_service;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_special_program_check CHECK (
    special_program IS NULL OR special_program IN (
      'wedding', 'concert', 'youth_program', 'christmas_service',
      'christmas_program', 'childrens_program', 'watch_night',
      'new_year_service', 'funeral', 'retreat', 'rally', 'other'
    )
  );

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

ALTER TABLE attendance_counts
  DROP CONSTRAINT IF EXISTS attendance_counts_category_check;
ALTER TABLE attendance_counts
  ADD CONSTRAINT attendance_counts_category_check
  CHECK (
    category = ANY (ARRAY[
      'children', 'teens', 'adults', 'youth', 'teachers', 'avs',
      'secretaries', 'senior_friends', 'spillover', 'visitors',
      'newcomers', 'other',
      'prayer_0730', 'prayer_0830', 'adults_teachers'
    ])
    OR category LIKE 'class:%'
    OR category LIKE 'centre:%'
  );
