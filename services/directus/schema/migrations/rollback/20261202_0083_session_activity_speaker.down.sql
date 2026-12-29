ALTER TABLE session_activities DROP CONSTRAINT IF EXISTS session_activities_speaker_fkey;
DROP INDEX IF EXISTS session_activities_speaker_idx;
ALTER TABLE session_activities DROP COLUMN IF EXISTS speaker;
