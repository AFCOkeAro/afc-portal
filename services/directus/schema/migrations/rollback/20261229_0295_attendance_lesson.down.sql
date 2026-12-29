-- Rollback for 0295 Sunday School lesson number/title on attendance_sessions.
ALTER TABLE attendance_sessions
  DROP COLUMN IF EXISTS lesson_title,
  DROP COLUMN IF EXISTS lesson_number;
