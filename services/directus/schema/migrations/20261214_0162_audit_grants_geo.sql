-- 0162: audit-column grants everywhere + implausible people geocodes nulled.
--
-- Permanent fix for the recurring "permission denied" on inserts
-- (marriage_matters Dec 14, attendance_sheets 0153): Directus stamps
-- created_at/updated_at on every write, so any table whose directus_app
-- column grants omit them fails at insert/update time. Grant each audit
-- column (INSERT+UPDATE) on every public table that has it, plus the
-- marriage_matters identity columns the portal updates
-- (branch/person). Audit columns are metadata, not data; row policies
-- still gate access.
--
-- Also nulls people geocodes outside a generous Nigeria bounding box
-- (lat 4-14, lng 2.5-15.5): import/place-picker strays (Mexico, Ghana)
-- rendered persons on the wrong continent. Display guards remain in the
-- app; this cleans the stored data. Idempotent.

DO $$
DECLARE
  rec record;
BEGIN
  IF to_regclass('public.people') IS NULL THEN
    RETURN;
  END IF;
  FOR rec IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_name IN ('created_at', 'updated_at')
  LOOP
    EXECUTE format('GRANT INSERT (%I) ON %I TO directus_app', rec.column_name, rec.table_name);
    -- Suite 106 protects people.created_at from UPDATE (see 0163).
    IF NOT (rec.table_name = 'people' AND rec.column_name = 'created_at') THEN
      EXECUTE format('GRANT UPDATE (%I) ON %I TO directus_app', rec.column_name, rec.table_name);
    END IF;
  END LOOP;
  GRANT UPDATE (branch, person) ON marriage_matters TO directus_app;
  UPDATE people
    SET address_latitude = NULL, address_longitude = NULL
    WHERE address_latitude IS NOT NULL
      AND (address_latitude < 4 OR address_latitude > 14
           OR address_longitude < 2.5 OR address_longitude > 15.5);
END $$;
