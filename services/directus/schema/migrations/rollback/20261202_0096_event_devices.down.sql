DROP INDEX IF EXISTS event_registrations_check_in_device_idx;

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_check_in_device_fkey;
ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_check_in_method_check;
ALTER TABLE event_registrations
  DROP COLUMN IF EXISTS checked_in_by;
ALTER TABLE event_registrations
  DROP COLUMN IF EXISTS check_in_device;
ALTER TABLE event_registrations
  DROP COLUMN IF EXISTS check_in_method;
ALTER TABLE event_registrations
  DROP COLUMN IF EXISTS checked_in_at;

DROP TABLE IF EXISTS event_devices;
