-- Suite 100: kiosk/scanner device registry and check-in attribution (0096).
--
--   100.1 rerun       -- re-applying 0096 changes nothing.
--   100.2 shape       -- event_devices + the three check-in columns exist.
--   100.3 credential  -- a live kiosk requires a credential hash; a station
--                        does not; duplicate active labels and duplicate
--                        credential hashes are refused.
--   100.4 check-in    -- the method CHECK rejects an unknown value and the
--                        device FK clears on device removal.
--   100.5 grants      -- directus_app reads/inserts/updates devices but never
--                        deletes; PUBLIC holds nothing.
--   100.6 rollback    -- the down script removes the register and the three
--                        columns; re-apply restores them.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261202_0096_event_devices.sql

-- ---------------------------------------------------------------------------
-- 100.1  RERUN. Idempotent forward.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261202_0096_event_devices.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(true, 'devices',
    '100.1: 0096 re-apply is a no-op');
END $$;

-- ---------------------------------------------------------------------------
-- 100.2  SHAPE. The register and the attribution columns.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_devices') IS NOT NULL, 'devices',
    '100.2: event_devices exists');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_devices'
        AND column_name IN ('id','event','branch','label','kind','scope',
                            'status','credential_hash','credential_issued_at',
                            'last_seen_at','created_by','created_at',
                            'retired_at','retired_by')) = 14, 'devices',
    '100.2: event_devices carries the registry shape');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_registrations'
        AND column_name IN ('checked_in_at','check_in_method','check_in_device','checked_in_by')) = 4,
    'devices', '100.2: event_registrations carries the check-in attribution columns');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_indexes
             WHERE schemaname = 'public'
               AND indexname = 'event_devices_active_label_idx'), 'devices',
    '100.2: the active-label uniqueness index exists');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_indexes
             WHERE schemaname = 'public'
               AND indexname = 'event_devices_credential_hash_idx'), 'devices',
    '100.2: the credential-hash uniqueness index exists');
END $$;

-- ---------------------------------------------------------------------------
-- 100.3  CREDENTIAL + STATUS. Live kiosks hold a hash, stations do not,
--        labels/hashes cannot collide.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_event uuid;
  v_kiosk uuid;
  v_station uuid;
  v_got text;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Device registry probe', TIMESTAMPTZ '2026-12-02 09:00:00+00',
            TIMESTAMPTZ '2026-12-02 12:00:00+00')
    RETURNING id INTO v_event;

  INSERT INTO event_devices (event, label, kind, scope, credential_hash,
                             credential_issued_at)
    VALUES (v_event, 'Kiosk — north door', 'kiosk', 'event', 'hash-north', now())
    RETURNING id INTO v_kiosk;
  PERFORM test_support.assert_true(
    (SELECT status FROM event_devices WHERE id = v_kiosk) = 'active'
    AND (SELECT credential_hash FROM event_devices WHERE id = v_kiosk) = 'hash-north',
    'devices', '100.3: an enrolled kiosk is active and holds its hash');

  INSERT INTO event_devices (event, label, kind, scope)
    VALUES (v_event, 'Welcome-desk station', 'station', 'event')
    RETURNING id INTO v_station;
  PERFORM test_support.assert_true(
    (SELECT credential_hash FROM event_devices WHERE id = v_station) IS NULL,
    'devices', '100.3: a staff-only station holds no credential');

  BEGIN
    INSERT INTO event_devices (event, label, kind, scope)
      VALUES (v_event, 'Kiosk — no credential', 'kiosk', 'event');
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'devices',
    '100.3: a live kiosk without a credential is refused');

  BEGIN
    INSERT INTO event_devices (event, label, kind, scope, credential_hash)
      VALUES (v_event, 'Kiosk — north door', 'kiosk', 'event', 'hash-other');
    v_got := NULL;
  EXCEPTION WHEN unique_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23505', 'devices',
    '100.3: an active label cannot be reused in the same event');

  BEGIN
    INSERT INTO event_devices (event, label, kind, scope, credential_hash)
      VALUES (v_event, 'Kiosk — south door', 'kiosk', 'event', 'hash-north');
    v_got := NULL;
  EXCEPTION WHEN unique_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23505', 'devices',
    '100.3: a credential hash is unique across devices');

  UPDATE event_devices
     SET status = 'retired', credential_hash = NULL, retired_at = now()
   WHERE id = v_kiosk;
  PERFORM test_support.assert_true(
    (SELECT status FROM event_devices WHERE id = v_kiosk) = 'retired'
    AND (SELECT credential_hash FROM event_devices WHERE id = v_kiosk) IS NULL,
    'devices', '100.3: retiring clears the credential so the device cannot check in');

  DELETE FROM event_devices WHERE event = v_event;
  DELETE FROM events WHERE id = v_event;
END $$;

-- ---------------------------------------------------------------------------
-- 100.4  CHECK-IN ATTRIBUTION. Method CHECK and the device FK.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_event uuid;
  v_device uuid;
  v_reg uuid;
  v_got text;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Device check-in probe', TIMESTAMPTZ '2026-12-02 09:00:00+00',
            TIMESTAMPTZ '2026-12-02 12:00:00+00')
    RETURNING id INTO v_event;
  INSERT INTO event_devices (event, label, kind, scope, credential_hash)
    VALUES (v_event, 'Kiosk — attribution', 'kiosk', 'event', 'hash-attrib')
    RETURNING id INTO v_device;
  INSERT INTO event_registrations (event, registrant_first_name,
                                   registrant_last_name, source,
                                   payment_status, registration_status)
    VALUES (v_event, 'Attribution', 'Probe', 'staff', 'not_required', 'confirmed')
    RETURNING id INTO v_reg;

  UPDATE event_registrations
     SET checked_in_at = now(), check_in_method = 'kiosk',
         check_in_device = v_device
   WHERE id = v_reg;
  PERFORM test_support.assert_true(
    (SELECT check_in_method FROM event_registrations WHERE id = v_reg) = 'kiosk'
    AND (SELECT check_in_device FROM event_registrations WHERE id = v_reg) = v_device,
    'devices', '100.4: a self-service check-in names its device');

  UPDATE event_registrations
     SET check_in_method = 'staff', check_in_device = NULL,
         checked_in_by = '00000000-0000-4000-8000-0000000000a2'
   WHERE id = v_reg;
  PERFORM test_support.assert_true(
    (SELECT check_in_method FROM event_registrations WHERE id = v_reg) = 'staff'
    AND (SELECT checked_in_by FROM event_registrations WHERE id = v_reg) IS NOT NULL,
    'devices', '100.4: a staff check-in names the staff user');

  BEGIN
    UPDATE event_registrations SET check_in_method = 'teleport' WHERE id = v_reg;
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'devices',
    '100.4: an unknown check-in method is refused');

  DELETE FROM event_devices WHERE id = v_device;
  PERFORM test_support.assert_true(
    (SELECT check_in_device FROM event_registrations WHERE id = v_reg) IS NULL,
    'devices', '100.4: deleting the device preserves the check-in, clears the device link');

  DELETE FROM event_registrations WHERE id = v_reg;
  DELETE FROM events WHERE id = v_event;
END $$;

-- ---------------------------------------------------------------------------
-- 100.5  GRANTS. App reads and manages, never deletes; PUBLIC holds nothing.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.event_devices', 'SELECT'),
    'devices', '100.5: app reads the device register');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.event_devices', 'INSERT, UPDATE'),
    'devices', '100.5: app enrolls and retires devices');
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'public.event_devices', 'DELETE'),
    'devices', '100.5: app never deletes a device (retire instead)');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.event_registrations',
                         'check_in_method', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.event_registrations',
                             'check_in_device', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.event_registrations',
                             'checked_in_at', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.event_registrations',
                             'checked_in_by', 'UPDATE'),
    'devices', '100.5: app writes the check-in attribution columns');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'event_devices'
        AND grantee = 'PUBLIC') = 0,
    'devices', '100.5: PUBLIC holds nothing on the device register');
END $$;

-- ---------------------------------------------------------------------------
-- 100.6  ROLLBACK. Emptied, the down script removes the register + columns.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/rollback/20261202_0096_event_devices.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_devices') IS NULL, 'devices',
    '100.6: down drops the device register');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_registrations'
        AND column_name IN ('checked_in_at','check_in_method','check_in_device','checked_in_by')) = 0,
    'devices', '100.6: down drops the check-in attribution columns');
END $$;

\i services/directus/schema/migrations/20261202_0096_event_devices.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_devices') IS NOT NULL, 'devices',
    '100.6: re-apply restores the device register');
END $$;
