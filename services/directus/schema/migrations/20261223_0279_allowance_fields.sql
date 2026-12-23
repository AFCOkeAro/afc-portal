-- 0279: allowance schedule corrections — Area replaces District, Name links
-- to a person, Branch links to a church branch, and S/N is removed.

DO $$
BEGIN
  IF to_regclass('public.finance_allowances') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'finance_allowances'
      AND column_name = 'district'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'finance_allowances'
      AND column_name = 'area'
  ) THEN
    ALTER TABLE finance_allowances RENAME COLUMN district TO area;
  END IF;
END $$;

ALTER TABLE finance_allowances
  ADD COLUMN IF NOT EXISTS person uuid REFERENCES people(id) ON DELETE SET NULL;
ALTER TABLE finance_allowances
  ADD COLUMN IF NOT EXISTS branch uuid REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE finance_allowances DROP COLUMN IF EXISTS serial_no;

DO $$
BEGIN
  IF to_regclass('public.finance_allowances') IS NULL THEN
    RETURN;
  END IF;
  DROP INDEX IF EXISTS finance_allowances_district_idx;
  DROP INDEX IF EXISTS finance_allowances_area_idx;
  CREATE INDEX IF NOT EXISTS finance_allowances_area_idx
    ON finance_allowances (area, name);
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
      WHERE collection = 'finance_allowances'
        AND field IN ('district', 'serial_no');
    INSERT INTO directus_fields (collection, field)
    SELECT 'finance_allowances', v.field FROM (VALUES ('area'), ('person'), ('branch')) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'finance_allowances' AND f.field = v.field
    );
  END IF;
END $$;
