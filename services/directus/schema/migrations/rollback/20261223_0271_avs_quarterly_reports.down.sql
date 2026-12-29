-- Rollback for 0271_avs_quarterly_reports.sql (batch 76).
-- Refuse while narrative rows exist, so saved challenges/testimonies are not
-- silently destroyed.

DO $$
DECLARE
  v_count integer := 0;
BEGIN
  IF to_regclass('public.avs_quarterly_reports') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_count FROM avs_quarterly_reports;
  IF v_count > 0 THEN
    RAISE EXCEPTION
      'refusing to roll back AVS quarterly reports: % saved report row(s) exist. Export them first.',
      v_count;
  END IF;
END $$;

DROP TABLE IF EXISTS avs_quarterly_reports;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'avs_quarterly_reports';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections
    WHERE collection = 'avs_quarterly_reports';
  END IF;
END $$;
