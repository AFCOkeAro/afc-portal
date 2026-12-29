-- Rollback for 0274_checklist_default_template.sql (batch 78).
-- Refuse while the all-years default template row exists.

DO $$
DECLARE
  v_count integer := 0;
BEGIN
  IF to_regclass('public.youth_checklist_templates') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_count FROM youth_checklist_templates WHERE year = 0;
  IF v_count > 0 THEN
    RAISE EXCEPTION
      'refusing to roll back all-years checklist template: the year 0 default row exists. Remove/export it first.';
  END IF;
END $$;

ALTER TABLE youth_checklist_templates
  DROP CONSTRAINT IF EXISTS youth_checklist_templates_year_check;
ALTER TABLE youth_checklist_templates
  ADD CONSTRAINT youth_checklist_templates_year_check
  CHECK (year BETWEEN 2000 AND 2100);
COMMENT ON TABLE youth_checklist_templates IS
  'Yearly candidate checklist templates (0200), editable by year.';
