-- 0092: per-session return check-out (owner request 2026-12-02).
--
-- Outdoor/off-site sessions set attendance_sessions.requires_checkout. The
-- desk records a return against the same event registration and session, so
-- "not returned" is a set difference, not a second attendance register.
--
-- Append-only: a check-out row is evidence of return. Undo is a DELETE by an
-- authorised desk user before the session closes; no UPDATE path is granted.

CREATE TABLE IF NOT EXISTS attendance_session_checkouts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session        uuid NOT NULL,
  registration   uuid NOT NULL,
  checked_out_at timestamptz NOT NULL DEFAULT now(),
  recorded_by    uuid,
  CONSTRAINT attendance_session_checkouts_once UNIQUE (session, registration)
);

COMMENT ON TABLE attendance_session_checkouts IS
  'AFC-1360: one row when a checked-in registrant returns from an outdoor/off-site session. Not returned = attended registrations without a row. session and registration are bare uuids under the existing register rebuild contracts (0021/0023); the routes join them.';

CREATE INDEX IF NOT EXISTS attendance_session_checkouts_registration_idx
  ON attendance_session_checkouts (registration);

CREATE INDEX IF NOT EXISTS attendance_session_checkouts_session_idx
  ON attendance_session_checkouts (session, checked_out_at);
CREATE INDEX IF NOT EXISTS attendance_session_checkouts_registration_idx
  ON attendance_session_checkouts (registration);

GRANT SELECT, INSERT, DELETE ON attendance_session_checkouts TO directus_app;
REVOKE ALL ON attendance_session_checkouts FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0092 Directus field metadata: directus_fields not present.';
    RETURN;
  END IF;
END $$;
