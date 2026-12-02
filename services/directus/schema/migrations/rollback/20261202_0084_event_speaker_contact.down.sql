ALTER TABLE event_speakers DROP CONSTRAINT IF EXISTS event_speakers_registration_fkey;
ALTER TABLE event_speakers DROP CONSTRAINT IF EXISTS event_speakers_sex_check;
ALTER TABLE event_speakers DROP COLUMN IF EXISTS registration;
ALTER TABLE event_speakers DROP COLUMN IF EXISTS sex;
ALTER TABLE event_speakers DROP COLUMN IF EXISTS phone;
ALTER TABLE event_speakers DROP COLUMN IF EXISTS email;
ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_source_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_source_check
  CHECK (source IN ('public_form', 'staff'));
