-- 0252: custom positional roles (Dec 2026).
--
-- Lets area administrators add named roles such as "Facilitators" under a
-- positional scope (Youth now; Department/Group can follow) and configure
-- their modules in Admin -> Role modules. Custom Youth roles can be assigned
-- on youth_officers rows, so the youth_officers.role CHECK is relaxed to a
-- non-empty key while the API validates built-in vs custom roles.

CREATE TABLE IF NOT EXISTS position_module_roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_kind  text NOT NULL CHECK (scope_kind IN ('youth', 'department', 'group')),
  role_key    text NOT NULL CHECK (role_key ~ '^[a-z0-9_]{1,80}$'),
  label       text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  description text,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT position_module_roles_once UNIQUE (scope_kind, role_key)
);

COMMENT ON TABLE position_module_roles IS
  'Custom positional roles created in Admin -> Role modules (e.g. Youth Facilitators) (0252).';

GRANT SELECT, INSERT, UPDATE, DELETE ON position_module_roles TO directus_app;
REVOKE ALL ON position_module_roles FROM PUBLIC;

ALTER TABLE youth_officers DROP CONSTRAINT IF EXISTS youth_officers_role_check;
ALTER TABLE youth_officers
  ADD CONSTRAINT youth_officers_role_check
  CHECK (role ~ '^[a-z0-9_]{1,80}$');

-- Accept built-in officer roles plus Youth roles created in
-- position_module_roles; unknown values still fail check_violation (23514).
CREATE OR REPLACE FUNCTION youth_officers_validate_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = ANY (ARRAY[
    'youth_head', 'youth_leader', 'secretary',
    'care_empowerment', 'outreach', 'youth_usher'
  ]) THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1 FROM position_module_roles
    WHERE scope_kind = 'youth' AND role_key = NEW.role
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'unknown youth officer role %', NEW.role
    USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS youth_officers_role_catalog_check ON youth_officers;
CREATE TRIGGER youth_officers_role_catalog_check
  BEFORE INSERT OR UPDATE OF role ON youth_officers
  FOR EACH ROW EXECUTE FUNCTION youth_officers_validate_role();

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('position_module_roles', 'shield-check',
     'Custom roles for positional module access (0252).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('position_module_roles','id'),
      ('position_module_roles','scope_kind'),
      ('position_module_roles','role_key'),
      ('position_module_roles','label'),
      ('position_module_roles','description'),
      ('position_module_roles','created_by'),
      ('position_module_roles','created_at'),
      ('position_module_roles','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
