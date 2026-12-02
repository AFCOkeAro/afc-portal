-- 0086: participant category on event registrations (board direction 2026-12-02).
--
-- Staff asked the registration list to say who is a speaker, senior friend or
-- volunteer, and to message those groups as segments. Ticket status already
-- answers "did they attend"; this column answers "how are they taking part".
--
-- It is deliberately a flat, checked label rather than a second status enum:
-- category and registration_status move independently. Existing rows default
-- to `participant`, so no backfill guess is made about people already booked.
--
-- Directus field metadata is added only where the system schema exists; the
-- scratch database has no directus_fields and the guarded skip is loud.

ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS participant_category text NOT NULL DEFAULT 'participant'
    CHECK (participant_category IN
      ('participant', 'speaker', 'senior_friend', 'volunteer'));

COMMENT ON COLUMN event_registrations.participant_category IS
  'AFC-1352: staff-owned participation label (participant/speaker/senior_friend/volunteer), independent of registration_status. Drives the list column and comms segments.';

CREATE INDEX IF NOT EXISTS event_registrations_participant_category_idx
  ON event_registrations (event, participant_category);

GRANT INSERT (participant_category), UPDATE (participant_category)
  ON event_registrations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE
      'Skipping 0086 Directus field metadata: directus_fields not present (not a Directus database).';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_registrations' AND field = 'participant_category'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_registrations', 'participant_category', 'select-dropdown',
       '{"choices":[{"text":"Participant","value":"participant"},{"text":"Speaker","value":"speaker"},{"text":"Senior friend","value":"senior_friend"},{"text":"Volunteer","value":"volunteer"}]}'::jsonb,
       false, false, 45, 'half',
       'AFC-1352: participation label used by the list and comms segments.');
  END IF;
END $$;
