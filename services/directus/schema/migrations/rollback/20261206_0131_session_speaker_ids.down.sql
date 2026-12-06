-- Rollback for 0131: drop the surrogate keys, restoring the composite keys.
--
-- No data change: the pair uniqueness the junctions enforce is identical
-- before and after; only the key shape moves.

ALTER TABLE session_activity_speakers
  DROP CONSTRAINT IF EXISTS session_activity_speakers_pair_unique;
ALTER TABLE session_activity_speakers
  DROP CONSTRAINT IF EXISTS session_activity_speakers_pkey;
ALTER TABLE session_activity_speakers
  DROP COLUMN IF EXISTS id;
ALTER TABLE session_activity_speakers
  ADD CONSTRAINT session_activity_speakers_pkey PRIMARY KEY (activity, speaker);

ALTER TABLE attendance_session_speakers
  DROP CONSTRAINT IF EXISTS attendance_session_speakers_pair_unique;
ALTER TABLE attendance_session_speakers
  DROP CONSTRAINT IF EXISTS attendance_session_speakers_pkey;
ALTER TABLE attendance_session_speakers
  DROP COLUMN IF EXISTS id;
ALTER TABLE attendance_session_speakers
  ADD CONSTRAINT attendance_session_speakers_pkey PRIMARY KEY (session, speaker);
