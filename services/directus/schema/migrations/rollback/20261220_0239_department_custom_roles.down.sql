-- rollback/20261220_0239_department_custom_roles.down.sql
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'departments' AND field = 'custom_roles';
  END IF;

  IF to_regclass('public.people_departments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS people_departments_role_guard ON people_departments;
    UPDATE people_departments
       SET role = 'member'
     WHERE role IS NULL
        OR role NOT IN ('member', 'leader', 'assistant', 'treasurer', 'secretary');
    ALTER TABLE people_departments ALTER COLUMN role SET NOT NULL;
    ALTER TABLE people_departments DROP CONSTRAINT IF EXISTS people_departments_role_check;
    ALTER TABLE people_departments
      ADD CONSTRAINT people_departments_role_check
      CHECK (role = ANY (ARRAY['member', 'leader', 'assistant', 'treasurer', 'secretary']));
  END IF;

  DROP FUNCTION IF EXISTS people_departments_validate_role();

  IF to_regclass('public.departments') IS NOT NULL THEN
    ALTER TABLE departments DROP CONSTRAINT IF EXISTS departments_custom_roles_array;
    ALTER TABLE departments DROP COLUMN IF EXISTS custom_roles;
  END IF;
END $$;
