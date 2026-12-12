-- 0146: welfare leadership registry (data-model-v4 §2.1 + §5).
--
-- The visitor officer assignment validates "Directus user -> linked person ->
-- current branch-scoped welfare appointment" against `leadership_appointments`
-- — a collection the validator referenced but which never existed, so EVERY
-- assignment answered 503. This migration ships the registry:
--
--   leadership_positions   the offices (seeded: Welfare Officer)
--   leadership_appointments  one row per person holding an office in a scope
--
-- Idempotent throughout; policy rows for the staff roles are seeded here
-- (mirroring the hand-configured row shapes) so the weekly parity audit sees
-- them. The visitor card manages appointments inline, resolving the
-- chicken-and-egg (no officer yet -> cannot assign).

CREATE TABLE IF NOT EXISTS leadership_positions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key        text NOT NULL UNIQUE,
  name       text NOT NULL,
  notes      text,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE leadership_positions IS
  'Leadership offices (data-model-v4 §5). key is the machine name routes filter on (e.g. welfare).';

CREATE TABLE IF NOT EXISTS leadership_appointments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person      uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  position    uuid NOT NULL REFERENCES leadership_positions(id) ON DELETE RESTRICT,
  scope_type  text NOT NULL CHECK (scope_type IN ('branch', 'zone', 'area')),
  branch      uuid REFERENCES branches(id) ON DELETE CASCADE,
  zone        uuid REFERENCES zones(id) ON DELETE CASCADE,
  area        uuid REFERENCES areas(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'current' CHECK (status IN ('current', 'ended')),
  started_at  date NOT NULL DEFAULT CURRENT_DATE,
  ended_at    date,
  created_by  uuid,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leadership_appointments_scope_match CHECK (
    (scope_type = 'branch' AND branch IS NOT NULL AND zone IS NULL AND area IS NULL)
    OR (scope_type = 'zone' AND zone IS NOT NULL AND branch IS NULL AND area IS NULL)
    OR (scope_type = 'area' AND area IS NOT NULL AND branch IS NULL AND zone IS NULL)
  )
);
COMMENT ON TABLE leadership_appointments IS
  'Person holding a leadership office in a scope (data-model-v4 §2.1). The visitor officer assignment validates the current branch-scoped welfare appointment here.';

CREATE UNIQUE INDEX IF NOT EXISTS leadership_appointments_current_unique
  ON leadership_appointments (person, position, branch)
  WHERE status = 'current' AND scope_type = 'branch';

CREATE INDEX IF NOT EXISTS leadership_appointments_branch_idx
  ON leadership_appointments (branch) WHERE status = 'current';

INSERT INTO leadership_positions (key, name, notes)
VALUES ('welfare', 'Welfare Officer', 'Branch welfare leadership (data-model-v4 §5).')
ON CONFLICT (key) DO NOTHING;

GRANT SELECT ON leadership_positions TO directus_app;
GRANT SELECT ON leadership_appointments TO directus_app;
GRANT INSERT (person, position, scope_type, branch, zone, area, status, started_at, created_by, notes),
      UPDATE (status, ended_at, updated_at, notes)
  ON leadership_appointments TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
VALUES
  ('leadership_positions', 'award',
   'Leadership offices (key = machine name).', false, false, 'all'),
  ('leadership_appointments', 'user-check',
   'Person holding a leadership office in a branch/zone/area.', false, false, 'all')
ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
VALUES
      ('leadership_positions', 'id'), ('leadership_positions', 'key'),
      ('leadership_positions', 'name'), ('leadership_positions', 'notes'),
      ('leadership_positions', 'created_at'),
      ('leadership_appointments', 'id'), ('leadership_appointments', 'person'),
      ('leadership_appointments', 'position'), ('leadership_appointments', 'scope_type'),
      ('leadership_appointments', 'branch'), ('leadership_appointments', 'zone'),
      ('leadership_appointments', 'area'), ('leadership_appointments', 'status'),
      ('leadership_appointments', 'started_at'), ('leadership_appointments', 'ended_at'),
      ('leadership_appointments', 'created_by'), ('leadership_appointments', 'notes'),
      ('leadership_appointments', 'created_at'), ('leadership_appointments', 'updated_at')
ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- Policy rows (mirror the hand-configured shapes): area admin all-rows,
-- zone admin zone-scoped, branch admin branch-scoped, department leader
-- branch read. Registration roles read positions for the intake picker.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, 'leadership_appointments', act.action,
    CASE
      WHEN pol.name = 'Zone Admin Policy' THEN
        '{"_and": [{"scope_type": {"_eq": "zone"}}, {"_or": [{"zone": {"_eq": "$CURRENT_USER.zone"}}, {"zone": {"_in": "$CURRENT_USER.zone_ids"}}]}]}'::jsonb
      WHEN pol.name = 'Branch Admin Policy' THEN
        '{"_and": [{"scope_type": {"_eq": "branch"}}, {"branch": {"_in": "$CURRENT_USER.branch_ids"}}]}'::jsonb
      ELSE NULL
    END,
    NULL, NULL, '*'
  FROM directus_policies pol
  CROSS JOIN (VALUES ('read'), ('create'), ('update')) AS act(action)
  WHERE pol.name IN ('Area Admin Policy', 'Zone Admin Policy', 'Branch Admin Policy')
  ON CONFLICT DO NOTHING;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, 'leadership_positions', 'read', NULL, NULL, NULL, '*'
  FROM directus_policies pol
  WHERE pol.name IN (
    'Area Admin Policy', 'Zone Admin Policy', 'Branch Admin Policy',
    'Department Leader Policy', 'Volunteer Policy',
    'Registration Assistant policy', 'Registration Desk policy'
  )
  ON CONFLICT DO NOTHING;
END $$;
