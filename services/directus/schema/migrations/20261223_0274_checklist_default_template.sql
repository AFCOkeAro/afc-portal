-- 0274: allow year 0 in youth_checklist_templates as the all-years default
-- checklist template (batch 78). A year-specific row still wins over it.
ALTER TABLE youth_checklist_templates
  DROP CONSTRAINT IF EXISTS youth_checklist_templates_year_check;
ALTER TABLE youth_checklist_templates
  ADD CONSTRAINT youth_checklist_templates_year_check
  CHECK (year BETWEEN 0 AND 2100);
COMMENT ON TABLE youth_checklist_templates IS
  'Yearly candidate checklist templates (0200; 0274 adds year 0 = all-years default), editable by year.';
