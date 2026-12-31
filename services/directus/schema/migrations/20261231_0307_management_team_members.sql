-- 0307: branch / zone / area management team members (Dec 2026).
--
-- A Pastor can add a person to their church management team from the Telegram
-- church profile and choose the portal/Telegram modules the member may open
-- (finance, reports, attendance, people, events, Sunday School). The member's
-- module grants are resolved in position-modules.ts for both Telegram and the
-- member portal, scoped to the unit where they were added.
--
-- Idempotent. Rollback: rollback/20261231_0307_management_team_members.down.sql

CREATE TABLE IF NOT EXISTS management_team_members (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type  text NOT NULL CHECK (scope_type IN ('branch', 'zone', 'area')),
  branch      uuid REFERENCES branches(id) ON DELETE CASCADE,
  zone        uuid REFERENCES zones(id) ON DELETE CASCADE,
  area        uuid REFERENCES areas(id) ON DELETE CASCADE,
  person      uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  title       text NOT NULL DEFAULT 'Management team',
  modules     jsonb NOT NULL DEFAULT '[]'::jsonb,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT management_team_members_scope_placement
    CHECK (
      (scope_type = 'branch' AND branch IS NOT NULL AND zone IS NULL AND area IS NULL) OR
      (scope_type = 'zone'   AND zone IS NOT NULL AND branch IS NULL AND area IS NULL) OR
      (scope_type = 'area'   AND area IS NOT NULL AND branch IS NULL AND zone IS NULL)
    ),
  CONSTRAINT management_team_members_modules_array
    CHECK (jsonb_typeof(modules) = 'array')
);

COMMENT ON TABLE management_team_members IS
  'Church management team members added from the Telegram church profile, with the modules each member may open (0307).';
COMMENT ON COLUMN management_team_members.modules IS
  'Selected module keys: finance, reports, attendance, people, events, sunday_school (0307).';

CREATE UNIQUE INDEX IF NOT EXISTS management_team_members_branch_person_active
  ON management_team_members (branch, person)
  WHERE scope_type = 'branch' AND status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS management_team_members_zone_person_active
  ON management_team_members (zone, person)
  WHERE scope_type = 'zone' AND status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS management_team_members_area_person_active
  ON management_team_members (area, person)
  WHERE scope_type = 'area' AND status = 'active';
CREATE INDEX IF NOT EXISTS management_team_members_person_idx
  ON management_team_members (person) WHERE status = 'active';

GRANT SELECT, INSERT, UPDATE, DELETE ON management_team_members TO directus_app;
REVOKE ALL ON management_team_members FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('management_team_members', 'users',
     'Church management team members and their module access (0307).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('management_team_members','id'),
      ('management_team_members','scope_type'),
      ('management_team_members','branch'),
      ('management_team_members','zone'),
      ('management_team_members','area'),
      ('management_team_members','person'),
      ('management_team_members','title'),
      ('management_team_members','modules'),
      ('management_team_members','status'),
      ('management_team_members','created_by'),
      ('management_team_members','created_at'),
      ('management_team_members','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
