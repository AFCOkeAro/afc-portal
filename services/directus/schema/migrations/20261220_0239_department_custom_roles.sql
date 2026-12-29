-- 0239: department custom roles + no-role members.
--
-- Departments/Group 4 already use the shared role names (leader, assistant,
-- treasurer, secretary) on people_departments. The board now wants each
-- department to define additional roles of its own, and to allow ordinary
-- members to sit in a department with no role at all.
--
--   departments.custom_roles   JSON array of role names configured for the
--                              department (validated against this list or the
--                              shared standard roles in the portal route)
--   people_departments.role    optional (NULL = no role) and free text so a
--                              configured department role can be stored
--
-- Idempotent; the rollback normalises non-standard/null roles back to
-- 'member' before restoring the old check constraint.

ALTER TABLE departments
  ADD COLUMN IF NOT EXISTS custom_roles jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN departments.custom_roles IS
  'Additional member role names configured for this department (JSON array).';

ALTER TABLE departments DROP CONSTRAINT IF EXISTS departments_custom_roles_array;
ALTER TABLE departments
  ADD CONSTRAINT departments_custom_roles_array
  CHECK (jsonb_typeof(custom_roles) = 'array');

GRANT SELECT (custom_roles), INSERT (custom_roles), UPDATE (custom_roles)
  ON departments TO directus_app;

ALTER TABLE people_departments ALTER COLUMN role DROP NOT NULL;
ALTER TABLE people_departments DROP CONSTRAINT IF EXISTS people_departments_role_check;
ALTER TABLE people_departments
  ADD CONSTRAINT people_departments_role_check
  CHECK (role IS NULL OR length(btrim(role)) > 0);

-- Enforce at the database boundary too: a member role must be one of the
-- shared standard roles, NULL (no role), or a role explicitly configured on
-- the member's department. This prevents arbitrary role inventions while
-- still allowing per-department extra roles.
CREATE OR REPLACE FUNCTION people_departments_validate_role()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_allowed boolean := false;
BEGIN
  IF NEW.role IS NULL THEN
    RETURN NEW;
  END IF;
  IF lower(btrim(NEW.role)) = ANY (
    ARRAY['member', 'leader', 'assistant', 'treasurer', 'secretary']
  ) THEN
    RETURN NEW;
  END IF;
  SELECT EXISTS (
    SELECT 1
      FROM departments d
     WHERE d.id = NEW.departments
       AND EXISTS (
         SELECT 1
           FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(d.custom_roles) = 'array'
                       THEN d.custom_roles ELSE '[]'::jsonb END
                ) AS configured(name)
          WHERE lower(btrim(configured.name)) = lower(btrim(NEW.role))
       )
  ) INTO v_allowed;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'role % is not a standard role or configured for this department', NEW.role
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS people_departments_role_guard ON people_departments;
CREATE TRIGGER people_departments_role_guard
  BEFORE INSERT OR UPDATE OF role, departments ON people_departments
  FOR EACH ROW EXECUTE FUNCTION people_departments_validate_role();

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'directus_fields'
          AND column_name = 'interface'
     ) THEN
    RAISE NOTICE 'Skipping 20261220_0239 Directus metadata: directus_fields full shape not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'departments' AND field = 'custom_roles'
  ) THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('departments', 'custom_roles', 'tags', '{}'::jsonb, false, false, 56, 'half', 'Additional roles configured for this department.');
  END IF;
END $$;
