-- 0131: surrogate keys for the multi-speaker junctions.
--
-- Directus only serves a collection with a single-column primary key;
-- composite-only junctions read as "does not exist" (403) even for the
-- administrator. Adds an id to both 0130 junctions and keeps the pair
-- unique, so the link set semantics do not change.

ALTER TABLE attendance_session_speakers
  DROP CONSTRAINT IF EXISTS attendance_session_speakers_pkey;
ALTER TABLE attendance_session_speakers
  ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE attendance_session_speakers
  DROP CONSTRAINT IF EXISTS attendance_session_speakers_pair_unique;
ALTER TABLE attendance_session_speakers
  ADD CONSTRAINT attendance_session_speakers_pkey PRIMARY KEY (id);
ALTER TABLE attendance_session_speakers
  ADD CONSTRAINT attendance_session_speakers_pair_unique UNIQUE (session, speaker);

ALTER TABLE session_activity_speakers
  DROP CONSTRAINT IF EXISTS session_activity_speakers_pkey;
ALTER TABLE session_activity_speakers
  ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE session_activity_speakers
  DROP CONSTRAINT IF EXISTS session_activity_speakers_pair_unique;
ALTER TABLE session_activity_speakers
  ADD CONSTRAINT session_activity_speakers_pkey PRIMARY KEY (id);
ALTER TABLE session_activity_speakers
  ADD CONSTRAINT session_activity_speakers_pair_unique UNIQUE (activity, speaker);
