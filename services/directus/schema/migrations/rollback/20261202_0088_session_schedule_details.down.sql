ALTER TABLE attendance_sessions DROP CONSTRAINT IF EXISTS attendance_sessions_speaker_fkey;
ALTER TABLE attendance_sessions DROP CONSTRAINT IF EXISTS attendance_sessions_time_order_check;
DROP INDEX IF EXISTS attendance_sessions_schedule_idx;
ALTER TABLE attendance_sessions DROP COLUMN IF EXISTS speaker;
ALTER TABLE attendance_sessions DROP COLUMN IF EXISTS venue;
ALTER TABLE attendance_sessions DROP COLUMN IF EXISTS end_time;
ALTER TABLE attendance_sessions DROP COLUMN IF EXISTS start_time;
ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_session_type_check;
ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_session_type_check
  CHECK (session_type IN (
    'sunday_school', 'elementary', 'devotional', 'youth_service',
    'revival_service', 'sunday_service', 'midweek', 'event', 'camp',
    'department', 'special'
  ));
