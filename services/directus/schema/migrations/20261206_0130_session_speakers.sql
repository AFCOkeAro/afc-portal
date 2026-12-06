-- 0130: multiple speakers per session and per programme item.
--
-- A panel or a breakout can carry several speakers. The legacy single
-- speaker columns stay (first selection mirrors into them, so older
-- readers keep working); the junction tables are the source of truth.
-- Backfilled from the legacy columns, so no programme loses its speaker.

CREATE TABLE IF NOT EXISTS attendance_session_speakers (
  session uuid NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  speaker uuid NOT NULL REFERENCES event_speakers(id) ON DELETE CASCADE,
  PRIMARY KEY (session, speaker)
);

CREATE TABLE IF NOT EXISTS session_activity_speakers (
  activity uuid NOT NULL REFERENCES session_activities(id) ON DELETE CASCADE,
  speaker uuid NOT NULL REFERENCES event_speakers(id) ON DELETE CASCADE,
  PRIMARY KEY (activity, speaker)
);

INSERT INTO attendance_session_speakers (session, speaker)
SELECT id, speaker FROM attendance_sessions WHERE speaker IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO session_activity_speakers (activity, speaker)
SELECT id, speaker FROM session_activities WHERE speaker IS NOT NULL
ON CONFLICT DO NOTHING;

COMMENT ON TABLE attendance_session_speakers IS
  'AFC multi-speaker: every speaker on a programme session (0130). The legacy attendance_sessions.speaker mirrors the first selection.';
COMMENT ON TABLE session_activity_speakers IS
  'AFC multi-speaker: every speaker on a programme item (0130). The legacy session_activities.speaker mirrors the first selection.';

CREATE INDEX IF NOT EXISTS attendance_session_speakers_speaker_idx
  ON attendance_session_speakers (speaker);
CREATE INDEX IF NOT EXISTS session_activity_speakers_speaker_idx
  ON session_activity_speakers (speaker);

GRANT SELECT, INSERT, DELETE ON attendance_session_speakers TO directus_app;
GRANT SELECT, INSERT, DELETE ON session_activity_speakers TO directus_app;
