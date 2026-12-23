-- 0277: staff allowance schedule from the Treasury allowances workbook.
-- Sensitive payroll-adjacent register: only super_admin/area_admin have portal
-- capabilities; the directus_app role carries the table DML grants used by the
-- portal server-token routes after their capability checks.

CREATE TABLE IF NOT EXISTS finance_allowances (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  region              text NOT NULL DEFAULT 'LAGOS'
                      CHECK (char_length(btrim(region)) BETWEEN 1 AND 120),
  district            text NOT NULL CHECK (char_length(btrim(district)) BETWEEN 1 AND 120),
  serial_no           integer CHECK (serial_no IS NULL OR serial_no > 0),
  name                text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  designation         text NOT NULL CHECK (char_length(btrim(designation)) BETWEEN 1 AND 160),
  zone_branch         text,
  basic_stipend       numeric(14,2) NOT NULL DEFAULT 0 CHECK (basic_stipend >= 0),
  data_allowance      numeric(14,2) NOT NULL DEFAULT 0 CHECK (data_allowance >= 0),
  housekeep_allowance numeric(14,2) NOT NULL DEFAULT 0 CHECK (housekeep_allowance >= 0),
  vehicle_allowance   numeric(14,2) NOT NULL DEFAULT 0 CHECK (vehicle_allowance >= 0),
  driver_allowance    numeric(14,2) NOT NULL DEFAULT 0 CHECK (driver_allowance >= 0),
  fuel_allowance      numeric(14,2) NOT NULL DEFAULT 0 CHECK (fuel_allowance >= 0),
  newspaper_allowance numeric(14,2) NOT NULL DEFAULT 0 CHECK (newspaper_allowance >= 0),
  others_allowance    numeric(14,2) NOT NULL DEFAULT 0 CHECK (others_allowance >= 0),
  active              boolean NOT NULL DEFAULT true,
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_allowances_district_idx
  ON finance_allowances (district, serial_no, name);
CREATE INDEX IF NOT EXISTS finance_allowances_active_idx
  ON finance_allowances (active, district, name);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON finance_allowances TO directus_app;
  END IF;
END $$;
REVOKE ALL ON finance_allowances FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability) VALUES
    ('finance_allowances', 'hand-coins', 'Staff allowance schedule from the Treasury workbook (0277).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'finance_allowances', v.field FROM (VALUES
      ('id'),('region'),('district'),('serial_no'),('name'),('designation'),('zone_branch'),
      ('basic_stipend'),('data_allowance'),('housekeep_allowance'),('vehicle_allowance'),
      ('driver_allowance'),('fuel_allowance'),('newspaper_allowance'),('others_allowance'),
      ('active'),('notes'),('created_at'),('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'finance_allowances' AND f.field = v.field
    );
  END IF;
END $$;
