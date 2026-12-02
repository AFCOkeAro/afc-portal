DROP INDEX IF EXISTS event_devices_pairing_expires_idx;
DROP INDEX IF EXISTS event_devices_pairing_code_hash_idx;

ALTER TABLE event_devices DROP CONSTRAINT IF EXISTS event_devices_credential;
ALTER TABLE event_devices ADD CONSTRAINT event_devices_credential
  CHECK (status = 'retired' OR kind = 'station' OR credential_hash IS NOT NULL);

ALTER TABLE event_devices DROP CONSTRAINT IF EXISTS event_devices_status_check;
ALTER TABLE event_devices ADD CONSTRAINT event_devices_status_check
  CHECK (status IN ('active', 'retired'));

ALTER TABLE event_devices DROP COLUMN IF EXISTS paired_at;
ALTER TABLE event_devices DROP COLUMN IF EXISTS pairing_expires_at;
ALTER TABLE event_devices DROP COLUMN IF EXISTS pairing_code_hash;
