\i services/directus/schema/migrations/20261218_0205_automation_rules.sql

DO $$
DECLARE v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.automation_rules') IS NOT NULL,
    'automation_rules', 'automation_rules table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.automation_rules','SELECT')
    AND has_table_privilege('directus_app','public.automation_rules','INSERT')
    AND has_table_privilege('directus_app','public.automation_rules','UPDATE')
    AND has_table_privilege('directus_app','public.automation_rules','DELETE'),
    'automation_rules', 'directus_app holds CRUD on automation_rules');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name='automation_rules') = 0,
    'automation_rules', 'PUBLIC holds nothing on automation_rules');
  INSERT INTO automation_rules (name, conditions, condition_match, if_actions, else_actions)
    VALUES ('Test rule 150', '[{"field":"age","operator":"gte","value":"18"}]'::jsonb, 'all',
            '[{"type":"set_status","field":"membership_status","value":"member"}]'::jsonb,
            '[{"type":"set_status","field":"membership_status","value":"child"}]'::jsonb)
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT jsonb_array_length(if_actions) = 1 FROM automation_rules WHERE id=v_id),
    'automation_rules', 'IF/ELSE actions write');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE automation_rules SET condition_match=''teleported'' WHERE id='''||v_id||'''',
    '23514', 'automation_rules', 'unknown condition match refused');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO automation_rules (name, conditions) VALUES (''Bad 150'', ''{"a":1}''::jsonb)',
    '23514', 'automation_rules', 'non-array conditions refused');
  DELETE FROM automation_rules WHERE id=v_id;
END $$;
