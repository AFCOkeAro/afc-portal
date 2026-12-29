-- 0235: append-only attendance session event log (check-in / return audit).
--
-- Every session check-in, duplicate scan, return checkout and post-return
-- re-scan records a timestamp and actor so rapid check-out/check-in patterns
-- are visible in the Return check screen. The existing attendance_records and
-- attendance_session_checkouts registers stay the current-state evidence; this
-- table is the chronological trail. Idempotent.

CREATE TABLE IF NOT EXISTS attendance_session_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session      uuid NOT NULL,
  event        uuid NOT NULL,
  registration uuid,
  person       uuid,
  action       text NOT NULL CHECK (action IN (
                 'check_in',
                 'check_in_duplicate',
                 'check_out',
                 'check_out_duplicate',
                 'check_in_after_checkout'
               )),
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  recorded_by  uuid,
  source       text NOT NULL DEFAULT 'system'
                 CHECK (source IN ('staff', 'kiosk', 'system')),
  detail       jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS attendance_session_events_session_time_idx
  ON attendance_session_events (session, occurred_at DESC);
CREATE INDEX IF NOT EXISTS attendance_session_events_registration_idx
  ON attendance_session_events (registration, occurred_at DESC)
  WHERE registration IS NOT NULL;
CREATE INDEX IF NOT EXISTS attendance_session_events_person_idx
  ON attendance_session_events (person, occurred_at DESC)
  WHERE person IS NOT NULL;

COMMENT ON TABLE attendance_session_events IS
  'Append-only chronological trail of session check-in and return-checkout actions (0235), used to spot rapid check-out/check-in patterns.';

GRANT SELECT, INSERT ON attendance_session_events TO directus_app;
REVOKE ALL ON attendance_session_events FROM PUBLIC;
