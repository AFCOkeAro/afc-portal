-- Rollback for 0130: drop the multi-speaker junctions.
--
-- The legacy single speaker columns are untouched, so every session and
-- item keeps its first (lead) speaker. Re-running 0130 re-creates empty
-- junctions and re-backfills from those columns.

DROP TABLE IF EXISTS session_activity_speakers;
DROP TABLE IF EXISTS attendance_session_speakers;
