-- 0187: youth officers, undergraduate home officer and POC role cleanup (Dec 2026).
--
-- youth_officers records Area/Zone/Branch youth officers (Youth Leader,
-- Secretary, Care and Empowerment; Area adds Youth Head and Outreach) and
-- lets a branch officer double as the parent zone officer for the same role.
-- campus_students.home_officer assigns an undergraduate to their home
-- branch youth officer. undergraduate_contact_logs gains summary_note and
-- other_mode_detail (what "other" mode entails). youth_pocs role check moves
-- away from the tutor/mentor vocabulary (POCs are liaison officers, not
-- tutors). Idempotent; Directus meta rows guarded for bare scratch DBs.

ALTER TABLE undergraduate_contact_logs
  ADD COLUMN IF NOT EXISTS summary_note text;
ALTER TABLE undergraduate_contact_logs
  ADD COLUMN IF NOT EXISTS other_mode_detail text;

GRANT SELECT (summary_note, other_mode_detail),
      INSERT (summary_note, other_mode_detail),
      UPDATE (summary_note, other_mode_detail)
  ON undergraduate_contact_logs TO directus_app;

CREATE TABLE IF NOT EXISTS youth_officers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person          uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role            text NOT NULL
                    CHECK (role IN ('youth_head', 'youth_leader', 'secretary',
                                    'care_empowerment', 'outreach')),
  scope_level     text NOT NULL
                    CHECK (scope_level IN ('area', 'zone', 'branch')),
  area            uuid REFERENCES areas(id) ON DELETE CASCADE,
  zone            uuid REFERENCES zones(id) ON DELETE CASCADE,
  branch          uuid REFERENCES branches(id) ON DELETE CASCADE,
  is_zone_officer boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'inactive')),
  notes           text,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT youth_officers_scope_placement CHECK (
    (scope_level = 'area' AND area IS NOT NULL AND zone IS NULL AND branch IS NULL)
    OR (scope_level = 'zone' AND zone IS NOT NULL AND area IS NOT NULL AND branch IS NULL)
    OR (scope_level = 'branch' AND branch IS NOT NULL AND zone IS NOT NULL AND area IS NOT NULL)
  ),
  CONSTRAINT youth_officers_zone_flag_branch_only CHECK (
    NOT is_zone_officer OR scope_level = 'branch'
  )
);

CREATE INDEX IF NOT EXISTS youth_officers_person_idx ON youth_officers (person);
CREATE INDEX IF NOT EXISTS youth_officers_area_idx ON youth_officers (area);
CREATE INDEX IF NOT EXISTS youth_officers_zone_idx ON youth_officers (zone);
CREATE INDEX IF NOT EXISTS youth_officers_branch_idx ON youth_officers (branch);
CREATE INDEX IF NOT EXISTS youth_officers_role_idx ON youth_officers (role);
CREATE INDEX IF NOT EXISTS youth_officers_status_idx ON youth_officers (status);

COMMENT ON TABLE youth_officers IS
  'Youth officers (0187): Area/Zone/Branch officers with role and placement. A branch row may set is_zone_officer for the parent zone officer of the same role.';

GRANT SELECT ON youth_officers TO directus_app;
GRANT INSERT (person, role, scope_level, area, zone, branch, is_zone_officer,
              status, notes, created_by, created_at, updated_at)
  ON youth_officers TO directus_app;
GRANT UPDATE (person, role, scope_level, area, zone, branch, is_zone_officer,
              status, notes, updated_at)
  ON youth_officers TO directus_app;
GRANT DELETE ON youth_officers TO directus_app;
REVOKE ALL ON youth_officers FROM PUBLIC;

ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS home_officer uuid REFERENCES youth_officers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS campus_students_home_officer_idx
  ON campus_students (home_officer) WHERE home_officer IS NOT NULL;
GRANT SELECT (home_officer), INSERT (home_officer), UPDATE (home_officer)
  ON campus_students TO directus_app;

-- POCs are liaison officers, not tutors: retire the tutor/mentor role values.
ALTER TABLE youth_pocs DROP CONSTRAINT IF EXISTS youth_pocs_role_check;
UPDATE youth_pocs
SET role = 'checklist_liaison'
WHERE role IN ('tutor', 'mentor');
ALTER TABLE youth_pocs
  ADD CONSTRAINT youth_pocs_role_check
  CHECK (role IN ('zonal_rep', 'branch_youth_leader', 'coordinator',
                  'admissions_officer', 'checklist_liaison', 'tech_assistant', 'other'));

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('youth_officers', 'users',
    'Area/Zone/Branch youth officers (0187).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('undergraduate_contact_logs', 'summary_note'),
      ('undergraduate_contact_logs', 'other_mode_detail'),
      ('campus_students', 'home_officer'),
      ('youth_officers', 'id'), ('youth_officers', 'person'),
      ('youth_officers', 'role'), ('youth_officers', 'scope_level'),
      ('youth_officers', 'area'), ('youth_officers', 'zone'),
      ('youth_officers', 'branch'), ('youth_officers', 'is_zone_officer'),
      ('youth_officers', 'status'), ('youth_officers', 'notes'),
      ('youth_officers', 'created_by'), ('youth_officers', 'created_at'),
      ('youth_officers', 'updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  -- Test/scratch stubs may omit Directus-only columns; the real Directus
  -- schema has validation, so copy the policy rows there.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'directus_permissions'
      AND column_name = 'validation'
  ) THEN
    INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
    SELECT policy, 'youth_officers', action, permissions, validation, presets, fields
    FROM directus_permissions
    WHERE collection = 'youth_profiles'
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
