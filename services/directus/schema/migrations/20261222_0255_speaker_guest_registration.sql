-- 0255: speaker guest / assistant registrations (Dec 2026).
--
-- The private speaker registration link now also accepts guests or assistants:
-- a speaker may add one accompanying guest/assistant in the same submit, or a
-- guest may use the link separately. Guests get their own event_registrations
-- row with participant_category 'guest' and source 'speaker_guest'; they are
-- NOT added to event_speakers because they are not speakers for sessions or
-- resources.

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_participant_category_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_participant_category_check
  CHECK (participant_category IN
    ('participant', 'speaker', 'guest', 'senior_friend', 'volunteer'));

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_extra_categories_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_extra_categories_check
  CHECK (
    extra_categories <@ ARRAY['participant', 'speaker', 'guest', 'senior_friend', 'volunteer']
  );

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_source_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_source_check
  CHECK (source IN ('public_form', 'staff', 'speaker', 'speaker_guest'));

COMMENT ON COLUMN event_registrations.participant_category IS
  'Staff-owned participation label (participant/speaker/guest/senior_friend/volunteer), independent of registration_status. Drives the list column and comms segments.';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL
     OR NOT EXISTS (
       SELECT 1
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'directus_fields'
          AND column_name = 'options'
     ) THEN
    RAISE NOTICE
      'Skipping 20261222_0255 Directus participant_category choices: directus_fields not present.';
    RETURN;
  END IF;
  UPDATE directus_fields
     SET options = '{"choices":[{"text":"Participant","value":"participant"},{"text":"Speaker","value":"speaker"},{"text":"Guest / Assistant","value":"guest"},{"text":"Senior friend","value":"senior_friend"},{"text":"Volunteer","value":"volunteer"}]}'::jsonb
   WHERE collection = 'event_registrations'
     AND field = 'participant_category';
END $$;
