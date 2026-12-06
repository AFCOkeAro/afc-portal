-- Suite 124: kiosk device access toggle + retired archive (0128).
--
-- Open kiosks keep working with no login while a closed tablet needs a staff
-- session, and retired rows get an archived home instead of lingering in the
-- live list. Verifies the column default, the widened status set, the archive
-- transition, and that the resolver still only honours active rows.

CREATE TABLE IF NOT EXISTS event_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event uuid NOT NULL,
  branch uuid,
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'kiosk',
  scope text NOT NULL DEFAULT 'event',
  status text NOT NULL DEFAULT 'active',
  credential_hash text,
  credential_issued_at timestamptz,
  last_seen_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  retired_by uuid,
  pairing_code_hash text,
  pairing_expires_at timestamptz,
  paired_at timestamptz
);

\i services/directus/schema/migrations/20261206_0128_device_access_archive.sql

DO $$
DECLARE
  v_event uuid;
  v_device uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'event_devices' AND column_name = 'open_access'
    ),
    'device-access', '124.1: the open_access column exists on event_devices');

  INSERT INTO events (title, start_at, end_at)
  VALUES ('Suite 124 device probe', TIMESTAMPTZ '2026-12-06 09:00:00+00',
          TIMESTAMPTZ '2026-12-06 12:00:00+00')
  RETURNING id INTO v_event;

  INSERT INTO event_devices (event, label, kind, scope, status)
  VALUES (v_event, 'suite 124 kiosk', 'kiosk', 'event', 'pending')
  RETURNING id INTO v_device;

  PERFORM test_support.assert_true(
    (SELECT open_access FROM event_devices WHERE id = v_device) = true,
    'device-access-default', '124.2: open_access defaults to true (current behaviour)');

  UPDATE event_devices SET status = 'retired' WHERE id = v_device;
  UPDATE event_devices SET status = 'archived' WHERE id = v_device;

  PERFORM test_support.assert_true(
    (SELECT status FROM event_devices WHERE id = v_device) = 'archived',
    'device-archive', '124.3: a retired row can move to archived');

  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM event_devices
       WHERE id = v_device AND status = 'active'
    ),
    'device-resolver', '124.4: an archived row is not an active row the resolver would honour');

  DELETE FROM event_devices WHERE id = v_device;
  DELETE FROM events WHERE id = v_event;
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261206_0128_device_access_archive.sql
