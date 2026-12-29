-- 0128: kiosk device access toggle + retired archive.
--
-- Operators asked for two things after one-tap enroll: a per-device choice
-- between open kiosks and staff-only tablets, and a home for retired rows
-- other than the live list (no hard delete — the check-in audit keeps the
-- device label). Adds open_access (default true, current behaviour) and an
-- 'archived' terminal status. Archived rows are never active so the device
-- resolver refuses them like retired ones; no resolver change needed.

ALTER TABLE event_devices
  ADD COLUMN IF NOT EXISTS open_access boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN event_devices.open_access IS
  'AFC kiosk access: true lets the device credential check people in on its own; false needs a staff session (the check-in route refuses the device path with device_closed).';

ALTER TABLE event_devices DROP CONSTRAINT IF EXISTS event_devices_status_check;
ALTER TABLE event_devices ADD CONSTRAINT event_devices_status_check
  CHECK (status IN ('pending', 'active', 'retired', 'archived'));

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261206_0128 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_devices' AND field = 'open_access'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_devices', 'open_access', 'boolean', '{}'::jsonb,
       false, false, 96, 'half',
       'AFC kiosk access: open kiosk vs staff-only tablet.');
  END IF;
END $$;
