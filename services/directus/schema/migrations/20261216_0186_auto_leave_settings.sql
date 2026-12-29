-- 0186: automatic leave balances by global/group duration (Dec 2026).
--
-- leave_settings holds the global annual leave duration (days per year,
-- default 21). leave_group_rules set a department-specific duration;
-- applying a global or group duration auto-creates/updates leave_balances
-- for active people in scope. Leave requests/approvals stay on one register.
-- Idempotent.

CREATE TABLE IF NOT EXISTS leave_settings (
  id           text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  default_days integer NOT NULL DEFAULT 21 CHECK (default_days BETWEEN 0 AND 365),
  updated_by   uuid,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
INSERT INTO leave_settings (id, default_days)
VALUES ('default', 21)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS leave_group_rules (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department     uuid NOT NULL UNIQUE,
  allowance_days integer NOT NULL CHECK (allowance_days BETWEEN 0 AND 365),
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leave_group_rules_department_idx
  ON leave_group_rules (department);

COMMENT ON TABLE leave_settings IS
  'Global leave duration setting (0186): days per year applied when auto-creating leave balances.';
COMMENT ON TABLE leave_group_rules IS
  'Department leave duration overrides (0186): applied automatically to active department members.';

GRANT SELECT ON leave_settings TO directus_app;
GRANT INSERT (id, default_days, updated_by, updated_at) ON leave_settings TO directus_app;
GRANT UPDATE (default_days, updated_by, updated_at) ON leave_settings TO directus_app;

GRANT SELECT ON leave_group_rules TO directus_app;
GRANT INSERT (department, allowance_days, created_by, created_at, updated_at)
  ON leave_group_rules TO directus_app;
GRANT UPDATE (allowance_days, updated_at) ON leave_group_rules TO directus_app;
GRANT DELETE ON leave_group_rules TO directus_app;

REVOKE ALL ON leave_settings FROM PUBLIC;
REVOKE ALL ON leave_group_rules FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('leave_settings', 'settings',
     'Global leave duration setting (0186).', false, false, 'all'),
    ('leave_group_rules', 'users',
     'Department leave duration overrides (0186).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('leave_settings', 'id'), ('leave_settings', 'default_days'),
      ('leave_settings', 'updated_by'), ('leave_settings', 'updated_at'),
      ('leave_group_rules', 'id'), ('leave_group_rules', 'department'),
      ('leave_group_rules', 'allowance_days'), ('leave_group_rules', 'created_by'),
      ('leave_group_rules', 'created_at'), ('leave_group_rules', 'updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
