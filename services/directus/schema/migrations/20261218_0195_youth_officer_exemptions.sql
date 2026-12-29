-- 0195: youth officer coverage exemptions (Dec 2026).
-- Every active area/zone/branch should have a youth officer unless it is
-- explicitly exempted with a reason (e.g. no youth work / awaiting
-- appointment). Exemptions are scoped to one area, zone or branch.

CREATE TABLE IF NOT EXISTS youth_officer_exemptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_level text NOT NULL CHECK (scope_level IN ('area', 'zone', 'branch')),
  area        uuid REFERENCES areas(id) ON DELETE CASCADE,
  zone        uuid REFERENCES zones(id) ON DELETE CASCADE,
  branch      uuid REFERENCES branches(id) ON DELETE CASCADE,
  reason      text NOT NULL,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT youth_officer_exemptions_placement CHECK (
    (scope_level = 'area' AND area IS NOT NULL AND zone IS NULL AND branch IS NULL)
    OR (scope_level = 'zone' AND zone IS NOT NULL AND area IS NULL AND branch IS NULL)
    OR (scope_level = 'branch' AND branch IS NOT NULL AND area IS NULL AND zone IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS youth_officer_exemptions_scope_uidx
  ON youth_officer_exemptions (scope_level, (COALESCE(area, zone, branch)));
CREATE INDEX IF NOT EXISTS youth_officer_exemptions_area_idx
  ON youth_officer_exemptions (area) WHERE area IS NOT NULL;
CREATE INDEX IF NOT EXISTS youth_officer_exemptions_zone_idx
  ON youth_officer_exemptions (zone) WHERE zone IS NOT NULL;
CREATE INDEX IF NOT EXISTS youth_officer_exemptions_branch_idx
  ON youth_officer_exemptions (branch) WHERE branch IS NOT NULL;

COMMENT ON TABLE youth_officer_exemptions IS
  'Exempted areas/zones/branches for youth officer coverage (0195), with reason.';

GRANT SELECT, INSERT, UPDATE, DELETE ON youth_officer_exemptions TO directus_app;
REVOKE ALL ON youth_officer_exemptions FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('youth_officer_exemptions', 'user-x',
    'Exempted areas/zones/branches for youth officer coverage (0195).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_officer_exemptions', 'id'), ('youth_officer_exemptions', 'scope_level'),
      ('youth_officer_exemptions', 'area'), ('youth_officer_exemptions', 'zone'),
      ('youth_officer_exemptions', 'branch'), ('youth_officer_exemptions', 'reason'),
      ('youth_officer_exemptions', 'created_by'), ('youth_officer_exemptions', 'created_at'),
      ('youth_officer_exemptions', 'updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
