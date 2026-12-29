\i services/directus/schema/migrations/20261218_0213_department_announcements.sql

DO $$
DECLARE v_area uuid; v_dept uuid; v_ann uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.department_announcements') IS NOT NULL,
    'department_announcements', 'department announcements table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.department_announcements','SELECT')
    AND has_table_privilege('directus_app','public.department_announcements','INSERT')
    AND has_table_privilege('directus_app','public.department_announcements','UPDATE')
    AND has_table_privilege('directus_app','public.department_announcements','DELETE'),
    'department_announcements', 'directus_app holds CRUD on department announcements');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name='department_announcements') = 0,
    'department_announcements', 'PUBLIC holds nothing on department announcements');
  INSERT INTO areas (name, code) VALUES ('Test Announcement Area','TEST-DA-0213') RETURNING id INTO v_area;
  INSERT INTO departments (name, code, department_type, area, status)
    VALUES ('Test Announcement Group','TEST-DAG-0213','group', v_area, 'active') RETURNING id INTO v_dept;
  INSERT INTO department_announcements (department, template_key, title, body, channel, recipient_count)
    VALUES (v_dept, 'new_birth', 'New birth', 'Dear {{name}}, good news!', 'whatsapp', 3)
    RETURNING id INTO v_ann;
  PERFORM test_support.assert_true(
    (SELECT recipient_count FROM department_announcements WHERE id=v_ann) = 3,
    'department_announcements', 'department announcement writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO department_announcements (department, template_key, body) VALUES ('''||v_dept||''',''teleported'',''Hello'')',
    '23514', 'department_announcements', 'unknown announcement template refused');
  DELETE FROM departments WHERE id=v_dept;
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM department_announcements WHERE id=v_ann),
    'department_announcements', 'department delete cascades to announcements');
  DELETE FROM areas WHERE id=v_area;
END $$;
