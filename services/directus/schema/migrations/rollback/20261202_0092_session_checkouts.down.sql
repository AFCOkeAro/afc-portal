-- Rollback for 0092: drop the per-session return check-out register.
DROP TABLE IF EXISTS attendance_session_checkouts;
