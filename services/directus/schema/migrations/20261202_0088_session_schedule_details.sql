-- 0088: event schedule detail — editable type, time, venue and speaker.
--
-- Board direction 2026-12-02: a programme session is more than a date and a
-- name. It has a type (breakout, panel, talk, Q&A, workshop...), a start and
-- end time, a room/venue for multi-room programmes, and a speaker. The type
-- stays editable after creation.
--
-- attendance_sessions is the single schedule model (0023), so the detail lives
-- there. The original 11 service keys remain; the new keys describe event
-- programme formats. Existing rows are untouched.

ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_session_type_check;
ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_session_type_check
  CHECK (session_type IN (
    'sunday_school', 'elementary', 'devotional', 'youth_service',
    'revival_service', 'sunday_service', 'midweek', 'event', 'camp',
    'department', 'special',
    'breakout', 'panel', 'talk', 'q_and_a', 'workshop', 'worship', 'other'
  ));

ALTER TABLE attendance_sessions ADD COLUMN IF NOT EXISTS start_time time;
ALTER TABLE attendance_sessions ADD COLUMN IF NOT EXISTS end_time time;
ALTER TABLE attendance_sessions ADD COLUMN IF NOT EXISTS venue text;
ALTER TABLE attendance_sessions ADD COLUMN IF NOT EXISTS speaker uuid;

ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_time_order_check;
ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_time_order_check
  CHECK (
    start_time IS NULL OR end_time IS NULL OR end_time >= start_time
  );

ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_speaker_fkey;
ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_speaker_fkey
  FOREIGN KEY (speaker) REFERENCES event_speakers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS attendance_sessions_schedule_idx
  ON attendance_sessions (session_date, start_time, venue)
  WHERE event IS NOT NULL;

GRANT INSERT (start_time, end_time, venue, speaker)
  ON attendance_sessions TO directus_app;
GRANT UPDATE (start_time, end_time, venue, speaker)
  ON attendance_sessions TO directus_app;
