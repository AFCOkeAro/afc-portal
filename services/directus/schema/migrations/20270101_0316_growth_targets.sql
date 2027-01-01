-- 0316: branch yearly church growth targets (Jan 2027).
--
-- Board decision Jan 2027: yearly targets are configured per branch for
-- attendance, newcomers, blessings and special-programme attendance. The
-- Church growth analytics report shows actual vs target variance and the
-- weekly growth digest reports progress. Idempotent.
-- Rollback: rollback/20270101_0316_growth_targets.down.sql

CREATE TABLE IF NOT EXISTS growth_targets (
  id                              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch                          uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  year                            integer NOT NULL CHECK (year >= 2000 AND year <= 2100),
  attendance_target               integer NOT NULL DEFAULT 0 CHECK (attendance_target >= 0),
  newcomers_target                integer NOT NULL DEFAULT 0 CHECK (newcomers_target >= 0),
  blessings_target                integer NOT NULL DEFAULT 0 CHECK (blessings_target >= 0),
  special_program_attendance_target integer NOT NULL DEFAULT 0
    CHECK (special_program_attendance_target >= 0),
  created_by                      uuid,
  updated_by                      uuid,
  created_at                      timestamptz NOT NULL DEFAULT now(),
  updated_at                      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT growth_targets_branch_year_unique UNIQUE (branch, year)
);

COMMENT ON TABLE growth_targets IS
  'Yearly branch growth targets for attendance, newcomers, blessings and special-programme attendance (0316).';

GRANT SELECT, INSERT, UPDATE, DELETE ON growth_targets TO directus_app;
REVOKE ALL ON growth_targets FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES (
    'growth_targets', 'flag',
    'Yearly branch growth targets used by Church growth analytics and digest (0316).',
    false, false, 'all'
  )
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'growth_targets', v.field
    FROM (VALUES
      ('id'),
      ('branch'),
      ('year'),
      ('attendance_target'),
      ('newcomers_target'),
      ('blessings_target'),
      ('special_program_attendance_target'),
      ('created_by'),
      ('updated_by'),
      ('created_at'),
      ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'growth_targets' AND f.field = v.field
    );
  END IF;
END $$;

-- Mirror attendance_sessions policy rows so the same scoped roles can read
-- targets and admins can maintain them. Route handlers still enforce the
-- role matrix capability gate.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions
    (policy, collection, action, permissions, fields)
  SELECT DISTINCT ON (p.policy, p.action)
    p.policy, 'growth_targets', p.action, p.permissions, p.fields
  FROM directus_permissions p
  WHERE p.collection = 'attendance_sessions'
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions d
      WHERE d.policy = p.policy
        AND d.collection = 'growth_targets'
        AND d.action = p.action
    )
  ORDER BY p.policy, p.action, p.id;
END $$;
