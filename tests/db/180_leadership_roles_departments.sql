-- Suite 180: configurable leadership roles (0238) + department custom roles (0239).
\i services/directus/schema/migrations/20261220_0238_leadership_roles.sql
\i services/directus/schema/migrations/20261220_0238_leadership_roles.sql
\i services/directus/schema/migrations/20261220_0239_department_custom_roles.sql
\i services/directus/schema/migrations/20261220_0239_department_custom_roles.sql
DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_person uuid;
  v_dept uuid;
  v_pos uuid;
  v_link uuid;
  v_appt uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'leadership_positions'
        AND column_name = 'sort_order' AND column_default IS NOT NULL)
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'leadership_positions'
        AND column_name = 'is_active' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'leadership_appointments'
        AND column_name = 'acting' AND is_nullable = 'NO'),
    'leadership_roles', '0238 adds sort_order, is_active and acting columns');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM leadership_positions
      WHERE key IN (
        'welfare', 'elementary_superintendent', 'avs_outreach_head',
        'youth_leader', 'usher', 'wcs', 'music', 'security', 'sanitation',
        'treasurer', 'secretary'
      )) = 11,
    'leadership_roles', 'named leadership offices are seeded (incl. 0146 welfare)');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'leadership_positions', 'sort_order', 'INSERT')
    AND has_column_privilege('directus_app', 'leadership_positions', 'is_active', 'UPDATE')
    AND has_column_privilege('directus_app', 'leadership_appointments', 'acting', 'INSERT')
    AND has_column_privilege('directus_app', 'leadership_appointments', 'acting', 'UPDATE'),
    'leadership_roles', 'directus_app holds column grants on new registry fields');

  INSERT INTO areas (name, code) VALUES ('Test Leadership Area', 'TEST-LDR-0238')
    RETURNING id INTO v_area;
  INSERT INTO zones (name, code, area) VALUES ('Test Leadership Zone', 'TEST-LDZ-0238', v_area)
    RETURNING id INTO v_zone;
  INSERT INTO branches (name, code, zone, area)
    VALUES ('Test Leadership Branch', 'TEST-LDB-0238', v_zone, v_area)
    RETURNING id INTO v_branch;
  INSERT INTO people (id, status) VALUES ('11111111-1111-4111-8111-111111118001'::uuid, 'active')
    RETURNING id INTO v_person;
  SELECT id INTO v_pos FROM leadership_positions WHERE key = 'youth_leader';
  INSERT INTO leadership_appointments
      (person, position, scope_type, branch, acting, status)
    VALUES (v_person, v_pos, 'branch', v_branch, true, 'current')
    RETURNING id INTO v_appt;
  PERFORM test_support.assert_true(
    (SELECT acting FROM leadership_appointments WHERE id = v_appt) = true,
    'leadership_roles', 'appointments persist the acting flag');
  UPDATE leadership_appointments SET acting = false WHERE id = v_appt;
  PERFORM test_support.assert_true(
    (SELECT acting FROM leadership_appointments WHERE id = v_appt) = false,
    'leadership_roles', 'appointments update the acting flag');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'departments'
        AND column_name = 'custom_roles' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'people_departments'
        AND column_name = 'role' AND is_nullable = 'YES'),
    'department_custom_roles', '0239 adds custom_roles and nullable member role');

  INSERT INTO departments (name, code, department_type, area)
    VALUES ('Test Role Group', 'TEST-ROLE-0239', 'group', v_area)
    RETURNING id INTO v_dept;
  PERFORM test_support.assert_true(
    (SELECT custom_roles FROM departments WHERE id = v_dept) = '[]'::jsonb,
    'department_custom_roles', 'custom_roles defaults to an empty JSON array');
  UPDATE departments
     SET custom_roles = '["Group Coordinator"]'::jsonb
   WHERE id = v_dept;
  PERFORM test_support.assert_true(
    (SELECT custom_roles FROM departments WHERE id = v_dept) = '["Group Coordinator"]'::jsonb,
    'department_custom_roles', 'custom role names persist as a JSON array');
  PERFORM test_support.assert_raises(NULL,
    format('UPDATE departments SET custom_roles = ''{"bad": true}''::jsonb WHERE id = %L', v_dept),
    '23514', 'department_custom_roles', 'custom_roles must remain a JSON array');

  INSERT INTO people_departments (people, departments, role, status)
    VALUES (v_person, v_dept, NULL, 'active')
    RETURNING id INTO v_link;
  PERFORM test_support.assert_true(
    (SELECT role FROM people_departments WHERE id = v_link) IS NULL,
    'department_custom_roles', 'a department member can have no role');
  UPDATE people_departments SET role = 'Group Coordinator' WHERE id = v_link;
  PERFORM test_support.assert_true(
    (SELECT role FROM people_departments WHERE id = v_link) = 'Group Coordinator',
    'department_custom_roles', 'a member can hold a configured custom role');
  PERFORM test_support.assert_raises(NULL,
    format('UPDATE people_departments SET role = '''' WHERE id = %L', v_link),
    '23514', 'department_custom_roles', 'blank role text is rejected');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.departments'::regclass
        AND conname = 'departments_custom_roles_array')
    AND EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.people_departments'::regclass
        AND conname = 'people_departments_role_check'),
    'department_custom_roles', '0239 check constraints are present');

  DELETE FROM people_departments WHERE id = v_link;
  DELETE FROM leadership_appointments WHERE id = v_appt;
  DELETE FROM departments WHERE id = v_dept;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
