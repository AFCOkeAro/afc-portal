-- 0084: speaker self-registration (board direction 2026-12-02).
--
-- A speaker is not a member, so the public speaker form must not create a
-- people/membership row. The contact facts the programme team needs (email,
-- phone, sex) live on the booking itself, alongside the existing external name
-- and status. A self-registered speaker also gets an event_registrations row
-- (person NULL) so they appear on the roster and receive a ticket; source
-- 'speaker' distinguishes them from public and staff rows.
--
-- source had a two-value CHECK; widen it to the third legitimate writer.
-- Existing rows are untouched.

ALTER TABLE event_speakers ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE event_speakers ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE event_speakers ADD COLUMN IF NOT EXISTS sex text;
ALTER TABLE event_speakers ADD COLUMN IF NOT EXISTS registration uuid;

ALTER TABLE event_speakers DROP CONSTRAINT IF EXISTS event_speakers_sex_check;
ALTER TABLE event_speakers ADD CONSTRAINT event_speakers_sex_check
  CHECK (sex IS NULL OR sex IN ('male', 'female'));

ALTER TABLE event_speakers DROP CONSTRAINT IF EXISTS event_speakers_registration_fkey;
ALTER TABLE event_speakers ADD CONSTRAINT event_speakers_registration_fkey
  FOREIGN KEY (registration) REFERENCES event_registrations(id) ON DELETE SET NULL;

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_source_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_source_check
  CHECK (source IN ('public_form', 'staff', 'speaker'));

GRANT INSERT (email, phone, sex, registration) ON event_speakers TO directus_app;
GRANT UPDATE (email, phone, sex, registration) ON event_speakers TO directus_app;
