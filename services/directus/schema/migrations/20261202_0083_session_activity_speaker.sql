-- 0083: link a schedule item to a speaker booking (board direction 2026-12-02).
--
-- Speakers and the schedule described the same programme twice: the speaker
-- register had no idea which session/item a speaker was speaking in, and the
-- builder had no way to say "this talk is by X". One nullable FK on
-- session_activities keeps the link on the item the speaker appears in, so a
-- speaker can take more than one slot and an item can exist without a speaker.
--
-- Writes are column grants, so the new column gets its own INSERT/UPDATE grant.

ALTER TABLE session_activities ADD COLUMN IF NOT EXISTS speaker uuid;

ALTER TABLE session_activities
  DROP CONSTRAINT IF EXISTS session_activities_speaker_fkey;
ALTER TABLE session_activities
  ADD CONSTRAINT session_activities_speaker_fkey
  FOREIGN KEY (speaker) REFERENCES event_speakers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS session_activities_speaker_idx
  ON session_activities (speaker)
  WHERE speaker IS NOT NULL;

GRANT INSERT (speaker) ON session_activities TO directus_app;
GRANT UPDATE (speaker) ON session_activities TO directus_app;
