-- Rollback for 20261223_0279_allowance_fields.sql.
-- Restores District + S/N and removes the person/branch links.

ALTER TABLE finance_allowances DROP COLUMN IF EXISTS person;
ALTER TABLE finance_allowances DROP COLUMN IF EXISTS branch;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'finance_allowances'
      AND column_name = 'area'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'finance_allowances'
      AND column_name = 'district'
  ) THEN
    ALTER TABLE finance_allowances RENAME COLUMN area TO district;
  END IF;
END $$;

ALTER TABLE finance_allowances ADD COLUMN IF NOT EXISTS serial_no integer
  CHECK (serial_no IS NULL OR serial_no > 0);

DO $$
BEGIN
  DROP INDEX IF EXISTS finance_allowances_area_idx;
  DROP INDEX IF EXISTS finance_allowances_district_idx;
  CREATE INDEX IF NOT EXISTS finance_allowances_district_idx
    ON finance_allowances (district, serial_no, name);
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
      WHERE collection = 'finance_allowances'
        AND field IN ('area', 'person', 'branch');
    INSERT INTO directus_fields (collection, field)
    SELECT 'finance_allowances', v.field FROM (VALUES ('district'), ('serial_no')) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'finance_allowances' AND f.field = v.field
    );
  END IF;
END $$;
