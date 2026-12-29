-- Rollback for 0270_outreach_locations_status_and_categories.sql (batch 76).
-- Refuse while rows use the newly added categories or while inactive rows
-- depend on the status column.

DO $$
DECLARE
  v_new_cat integer := 0;
  v_inactive integer := 0;
BEGIN
  IF to_regclass('public.outreach_locations') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_new_cat FROM outreach_locations
  WHERE category IN ('primary_secondary', 'nursery_primary', 'nursery_only');
  IF v_new_cat > 0 THEN
    RAISE EXCEPTION
      'refusing to roll back outreach categories: % location row(s) use the new categories. Re-categorise them first.',
      v_new_cat;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'outreach_locations'
      AND column_name = 'status'
  ) THEN
    SELECT count(*) INTO v_inactive FROM outreach_locations WHERE status = 'inactive';
    IF v_inactive > 0 THEN
      RAISE EXCEPTION
        'refusing to roll back outreach status: % location row(s) are inactive. Reactivate/export them first.',
        v_inactive;
    END IF;
  END IF;
END $$;

ALTER TABLE outreach_locations
  DROP CONSTRAINT IF EXISTS outreach_locations_status_check;
DROP INDEX IF EXISTS outreach_locations_status_idx;
ALTER TABLE outreach_locations
  DROP COLUMN IF EXISTS status;

ALTER TABLE outreach_locations
  DROP CONSTRAINT IF EXISTS outreach_locations_category_check;
ALTER TABLE outreach_locations
  ADD CONSTRAINT outreach_locations_category_check
  CHECK (category IN
    ('primary_school', 'secondary_school', 'prison',
     'skills_centre', 'hospital', 'other'));

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'outreach_locations' AND field = 'status';
  END IF;
END $$;
