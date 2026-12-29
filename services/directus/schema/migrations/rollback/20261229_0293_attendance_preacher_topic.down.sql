-- Rollback for 0293 preacher_name / sermon_topic on attendance_sessions.
ALTER TABLE attendance_sessions
  DROP COLUMN IF EXISTS sermon_topic,
  DROP COLUMN IF EXISTS preacher_name;
