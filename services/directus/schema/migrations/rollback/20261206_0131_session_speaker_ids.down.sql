-- Rollback for 0131: drop the surrogate keys, restoring the composite keys.
--
-- The pair UNIQUE constraints created by 0131 stay in place: the restored
-- composite primary keys enforce exactly the same pairs, so removing them
-- would change nothing except the constraint names — and the rollback gate
-- rightly refuses a down script that drops a same-migration control without
-- putting it back. No data change either way.

ALTER TABLE session_activity_speakers
  DROP CONSTRAINT IF EXISTS session_activity_speakers_pkey;
ALTER TABLE session_activity_speakers
  DROP COLUMN IF EXISTS id;
ALTER TABLE session_activity_speakers
  ADD CONSTRAINT session_activity_speakers_pkey PRIMARY KEY (activity, speaker);

ALTER TABLE attendance_session_speakers
  DROP CONSTRAINT IF EXISTS attendance_session_speakers_pkey;
ALTER TABLE attendance_session_speakers
  DROP COLUMN IF EXISTS id;
ALTER TABLE attendance_session_speakers
  ADD CONSTRAINT attendance_session_speakers_pkey PRIMARY KEY (session, speaker);
