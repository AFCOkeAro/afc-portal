-- Rollback 0253: restore per-department-only custom roles guard from 0239.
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
