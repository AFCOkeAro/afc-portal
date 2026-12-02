-- 0096: kiosk/scanner device registry and check-in attribution.
--
-- The kiosk surface was public but still depended on a staff login left on the
-- tablet: every check-in ran with the usher's grant, and nothing recorded which
-- device performed it. This registry issues a one-time device credential, lets
-- staff retire a device immediately (no deploy), and stamps the check-in row so
-- a self-service check-in names the device and a desk check-in names the staff
-- method.
--
-- Credentials are stored as SHA-256 hashes only. The plaintext is returned once
-- when a device is enrolled or re-enrolled and is never selectable afterwards.

CREATE TABLE IF NOT EXISTS event_devices (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event                uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  branch               uuid REFERENCES branches(id) ON DELETE SET NULL,
  label                text NOT NULL,
  kind                 text NOT NULL DEFAULT 'kiosk'
                         CHECK (kind IN ('kiosk', 'station', 'scanner')),
  scope                text NOT NULL DEFAULT 'event'
                         CHECK (scope IN ('event', 'branch')),
  status               text NOT NULL DEFAULT 'active'
                         CHECK (status IN ('active', 'retired')),
  credential_hash      text,
  credential_issued_at timestamptz,
  last_seen_at         timestamptz,
  created_by           uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  retired_at           timestamptz,
  retired_by           uuid,
  CONSTRAINT event_devices_label_length
    CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  -- A live self-service device always holds a credential. Retired devices and
  -- the staff-only Station kind do not.
  CONSTRAINT event_devices_credential
    CHECK (status = 'retired' OR kind = 'station' OR credential_hash IS NOT NULL)
);

ALTER TABLE event_devices
  DROP CONSTRAINT IF EXISTS event_devices_event_fkey;
ALTER TABLE event_devices
  ADD CONSTRAINT event_devices_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;

COMMENT ON TABLE event_devices IS
  'Kiosk/scanner registry. The plaintext credential is issued once and stored only as a SHA-256 hash; retiring clears the hash so the device can check nobody in.';

CREATE UNIQUE INDEX IF NOT EXISTS event_devices_active_label_idx
  ON event_devices (event, lower(label))
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS event_devices_credential_hash_idx
  ON event_devices (credential_hash)
  WHERE credential_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS event_devices_event_status_idx
  ON event_devices (event, status, label);

GRANT SELECT, INSERT, UPDATE ON event_devices TO directus_app;
REVOKE ALL ON event_devices FROM PUBLIC;

-- Check-in attribution: the method and (for a kiosk/scanner) the registered
-- device. Existing rows stay NULL; no history is rewritten.
ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS checked_in_at timestamptz;
ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS check_in_method text;
ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS check_in_device uuid;
ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS checked_in_by uuid;

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_check_in_method_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_check_in_method_check
  CHECK (check_in_method IS NULL OR check_in_method IN ('kiosk', 'staff'));

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_check_in_device_fkey;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_check_in_device_fkey
  FOREIGN KEY (check_in_device) REFERENCES event_devices(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS event_registrations_check_in_device_idx
  ON event_registrations (check_in_device)
  WHERE check_in_device IS NOT NULL;

GRANT SELECT (checked_in_at, check_in_method, check_in_device, checked_in_by)
  ON event_registrations TO directus_app;
GRANT UPDATE (checked_in_at, check_in_method, check_in_device, checked_in_by)
  ON event_registrations TO directus_app;
