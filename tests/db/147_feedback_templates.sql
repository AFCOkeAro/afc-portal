\i services/directus/schema/migrations/20261218_0202_feedback_templates.sql

DO $$
DECLARE v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.feedback_templates') IS NOT NULL,
    'feedback_templates', 'feedback_templates table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.feedback_templates','SELECT')
    AND has_table_privilege('directus_app','public.feedback_templates','INSERT')
    AND has_table_privilege('directus_app','public.feedback_templates','UPDATE')
    AND has_table_privilege('directus_app','public.feedback_templates','DELETE'),
    'feedback_templates', 'directus_app holds CRUD on feedback_templates');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name='feedback_templates') = 0,
    'feedback_templates', 'PUBLIC holds nothing on feedback_templates');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM feedback_templates WHERE name IN ('Event feedback','Retreat feedback')) = 2,
    'feedback_templates', 'default event and retreat templates seeded');
  INSERT INTO feedback_templates (name, description, questions)
    VALUES ('Test template 147', 'desc', '[{"key":"q1","label":"Q1","type":"radio","options":["Yes","No"]}]'::jsonb)
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT jsonb_array_length(questions) FROM feedback_templates WHERE id=v_id) = 1,
    'feedback_templates', 'template questions write');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO feedback_templates (name) VALUES (''Test template 147'')',
    '23505', 'feedback_templates', 'duplicate template name refused');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO feedback_templates (name, questions) VALUES (''Bad questions 147'', ''{"a":1}''::jsonb)',
    '23514', 'feedback_templates', 'non-array questions refused');
  DELETE FROM feedback_templates WHERE id=v_id;
END $$;
