-- 0251: role-based module access for Youth, Departments and Groups (Dec 2026).
--
-- One row per (scope_kind, role_key) records the portal/Telegram modules a
-- positional role may open. Unlike event_collaborators (per person + event),
-- these grants are keyed by role only: youth officers/POCs, department
-- workspace roles, and group workspace roles.

CREATE TABLE IF NOT EXISTS position_module_access (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_kind  text NOT NULL CHECK (scope_kind IN ('youth', 'department', 'group')),
  role_key    text NOT NULL CHECK (char_length(role_key) BETWEEN 1 AND 80),
  modules     jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT position_module_access_once UNIQUE (scope_kind, role_key)
);

COMMENT ON TABLE position_module_access IS
  'Role -> module selection for positional access: youth roles (Youth Leader, Secretary, C&E, POCs), department roles and group roles (0251).';

GRANT SELECT, INSERT, UPDATE ON position_module_access TO directus_app;
REVOKE ALL ON position_module_access FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('position_module_access', 'shield-check',
     'Role-based module access for Youth, Departments and Groups (0251).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('position_module_access','id'),
      ('position_module_access','scope_kind'),
      ('position_module_access','role_key'),
      ('position_module_access','modules'),
      ('position_module_access','updated_by'),
      ('position_module_access','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
