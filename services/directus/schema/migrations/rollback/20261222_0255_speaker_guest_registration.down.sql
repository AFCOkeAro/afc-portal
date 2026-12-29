-- Rollback 0255: restore the pre-guest participant/source constraints.
-- Refuse while any guest registration exists so the narrower checks cannot
-- fail halfway or silently drop legitimate guest registrations.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM event_registrations
     WHERE participant_category = 'guest'
        OR 'guest' = ANY (extra_categories)
        OR source = 'speaker_guest'
  ) THEN
    RAISE EXCEPTION
      'refusing to roll back speaker guest registrations while guest rows exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_participant_category_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_participant_category_check
  CHECK (participant_category IN
    ('participant', 'speaker', 'senior_friend', 'volunteer'));

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_extra_categories_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_extra_categories_check
  CHECK (
    extra_categories <@ ARRAY['participant', 'speaker', 'senior_friend', 'volunteer']
  );

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_source_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_source_check
  CHECK (source IN ('public_form', 'staff', 'speaker'));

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
    RETURN;
  END IF;
  UPDATE directus_fields
     SET options = '{"choices":[{"text":"Participant","value":"participant"},{"text":"Speaker","value":"speaker"},{"text":"Senior friend","value":"senior_friend"},{"text":"Volunteer","value":"volunteer"}]}'::jsonb
   WHERE collection = 'event_registrations'
     AND field = 'participant_category';
END $$;
