-- 0097: one-time QR pairing for kiosk/scanner devices.
--
-- Phase 2 issued a credential URL at enrollment. A tablet should not need a
-- URL typed on its keyboard: the admin now displays a one-time QR, the kiosk
-- scans it, and the portal exchanges the short-lived pairing code for the
-- device credential. The code is cleared on first exchange and expires after
-- 15 minutes.
--
-- A device waiting to be paired is 'pending' and holds no credential; the
-- check-in route already refuses a device without a credential, so a pending
-- row can never check anyone in.

ALTER TABLE event_devices ADD COLUMN IF NOT EXISTS pairing_code_hash text;
ALTER TABLE event_devices ADD COLUMN IF NOT EXISTS pairing_expires_at timestamptz;
ALTER TABLE event_devices ADD COLUMN IF NOT EXISTS paired_at timestamptz;

ALTER TABLE event_devices DROP CONSTRAINT IF EXISTS event_devices_status_check;
ALTER TABLE event_devices ADD CONSTRAINT event_devices_status_check
  CHECK (status IN ('pending', 'active', 'retired'));

ALTER TABLE event_devices DROP CONSTRAINT IF EXISTS event_devices_credential;
ALTER TABLE event_devices ADD CONSTRAINT event_devices_credential
  CHECK (status <> 'active' OR kind = 'station' OR credential_hash IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS event_devices_pairing_code_hash_idx
  ON event_devices (pairing_code_hash)
  WHERE pairing_code_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS event_devices_pairing_expires_idx
  ON event_devices (pairing_expires_at)
  WHERE pairing_expires_at IS NOT NULL;
