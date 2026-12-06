-- Rollback for 0128: kiosk device access toggle + retired archive.
--
-- Documented no-refine path: archived rows are re-homed to retired (the
-- terminal audit state they came from) before the status set shrinks, and
-- open_access is dropped after the metadata row goes. Refusing to strand
-- rows outside the check is the whole point of the guard order below.

UPDATE event_devices SET status = 'retired' WHERE status = 'archived';

ALTER TABLE event_devices DROP CONSTRAINT IF EXISTS event_devices_status_check;
ALTER TABLE event_devices ADD CONSTRAINT event_devices_status_check
  CHECK (status IN ('pending', 'active', 'retired'));

DELETE FROM directus_fields WHERE collection = 'event_devices' AND field = 'open_access';

ALTER TABLE event_devices DROP COLUMN IF EXISTS open_access;
