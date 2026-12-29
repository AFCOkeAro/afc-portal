\i services/directus/schema/migrations/20261218_0193_badge_template_fields.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='event_print_jobs' AND column_name='branch_name')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='event_print_jobs' AND column_name='team_name'),
    'badge_template', 'event_print_jobs has branch_name and team_name');
  PERFORM test_support.assert_true(
    to_regclass('public.event_print_templates') IS NOT NULL
    AND has_table_privilege('directus_app','public.event_print_templates','SELECT')
    AND has_column_privilege('directus_app','public.event_print_templates','qr_x_mm','UPDATE'),
    'badge_template', 'event_print_templates exists with grants');
END $$;
