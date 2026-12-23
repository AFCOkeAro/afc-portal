-- Suite 200: batch 78 migrations (0273 campus directory/match, 0274 default checklist year).

\i services/directus/schema/migrations/20261223_0273_campus_campuses_and_match.sql
\i services/directus/schema/migrations/20261223_0274_checklist_default_template.sql
\i services/directus/schema/migrations/20261223_0273_campus_campuses_and_match.sql
\i services/directus/schema/migrations/20261223_0274_checklist_default_template.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.campus_campuses') IS NOT NULL,
    'batch78', 'campus_campuses table exists');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM campus_campuses c
      JOIN campus_institutions i ON i.id = c.institution
      WHERE i.name = 'University of Lagos' AND c.name = 'LUTH Idi-Araba Campus'
    ),
    'batch78', 'UNILAG LUTH Idi-Araba campus seeded');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM campus_campuses c
      JOIN campus_institutions i ON i.id = c.institution
      WHERE i.name = 'Lagos State University' AND c.name = 'Epe Campus'
    ),
    'batch78', 'LASU Epe campus seeded');
  PERFORM test_support.assert_true(
    to_regclass('public.campus_match_reports') IS NOT NULL,
    'batch78', 'campus_match_reports table exists');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'campus_students'
        AND column_name = 'campus'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'campus_students'
        AND column_name = 'campus_match_status'
    ),
    'batch78', 'campus_students carries campus + match status');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'campus_students', 'campus', 'UPDATE')
    AND has_table_privilege('directus_app', 'campus_campuses', 'SELECT')
    AND has_column_privilege('directus_app', 'campus_match_reports', 'note', 'UPDATE'),
    'batch78', 'directus_app has campus/campus-match privileges');

  -- Year 0 allowed for the all-years default template; 2101 still rejected.
  INSERT INTO youth_checklist_templates (year, groups)
  VALUES (0, '[{"key":"g","title":"Group","items":[{"key":"i","label":"Item"}]}]'::jsonb)
  ON CONFLICT (year) DO NOTHING;
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM youth_checklist_templates WHERE year = 0),
    'batch78', 'year 0 default checklist template row accepted');
  DELETE FROM youth_checklist_templates WHERE year = 0;

  PERFORM test_support.assert_raises(
    NULL,
    'INSERT INTO youth_checklist_templates (year, groups) VALUES (2101, ''[]''::jsonb)',
    '23514', 'batch78', 'year above 2100 rejected');
END $$;

\i services/directus/schema/migrations/rollback/20261223_0274_checklist_default_template.down.sql
\i services/directus/schema/migrations/rollback/20261223_0273_campus_campuses_and_match.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.campus_campuses') IS NULL,
    'batch78', 'rollback removes campus_campuses');
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'campus_students'
        AND column_name = 'campus'
    ),
    'batch78', 'rollback removes campus_students.campus');
END $$;

\i services/directus/schema/migrations/20261223_0273_campus_campuses_and_match.sql
\i services/directus/schema/migrations/20261223_0274_checklist_default_template.sql
