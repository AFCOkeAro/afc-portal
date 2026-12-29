-- 0179: youth education trackers (Dec 2026).
--
-- Secondary tracker: youth_profiles gains secondary_class + secondary_department
-- (current class and department for senior class). Candidate checklist:
-- youth_profiles.checklist jsonb (key -> true, keys defined in @afc/shared
-- youth-trackers). Exam/admission tracker: exam_results.course for the
-- institution course an admission row maps to. Undergraduate/graduate trackers:
-- campus_students gains school_branch (school branch church), checkin_date
-- (last YDD official check-in) and afcf_handshake_date. POCs portals: new
-- youth_pocs register (zone/branch education points of contact).
-- Idempotent; Directus meta rows guarded for bare scratch DBs.

ALTER TABLE youth_profiles
  ADD COLUMN IF NOT EXISTS secondary_class text
    CHECK (secondary_class IS NULL OR secondary_class IN
      ('jss1', 'jss2', 'jss3', 'ss1', 'ss2', 'ss3', 'completed'));
ALTER TABLE youth_profiles
  ADD COLUMN IF NOT EXISTS secondary_department text
    CHECK (secondary_department IS NULL OR secondary_department IN
      ('science', 'arts', 'commerce', 'technical', 'general'));
ALTER TABLE youth_profiles
  ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE exam_results ADD COLUMN IF NOT EXISTS course text;

ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS school_branch text;
ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS checkin_date date;
ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS afcf_handshake_date date;

GRANT SELECT (secondary_class, secondary_department, checklist),
      INSERT (secondary_class, secondary_department, checklist),
      UPDATE (secondary_class, secondary_department, checklist)
  ON youth_profiles TO directus_app;
GRANT SELECT (course), INSERT (course), UPDATE (course)
  ON exam_results TO directus_app;
GRANT SELECT (school_branch, checkin_date, afcf_handshake_date),
      INSERT (school_branch, checkin_date, afcf_handshake_date),
      UPDATE (school_branch, checkin_date, afcf_handshake_date)
  ON campus_students TO directus_app;

CREATE TABLE IF NOT EXISTS youth_pocs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  role       text NOT NULL DEFAULT 'other'
               CHECK (role IN ('zonal_rep', 'branch_youth_leader', 'tutor',
                               'mentor', 'coordinator', 'tech_assistant', 'other')),
  person     uuid,
  email      text,
  phone      text,
  subjects   text,
  zone       uuid REFERENCES zones(id) ON DELETE SET NULL,
  branch     uuid REFERENCES branches(id) ON DELETE SET NULL,
  status     text NOT NULL DEFAULT 'active'
               CHECK (status IN ('active', 'inactive')),
  notes      text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youth_pocs_role_idx ON youth_pocs (role);
CREATE INDEX IF NOT EXISTS youth_pocs_zone_idx ON youth_pocs (zone);
CREATE INDEX IF NOT EXISTS youth_pocs_branch_idx ON youth_pocs (branch);
CREATE INDEX IF NOT EXISTS youth_pocs_status_idx ON youth_pocs (status);

COMMENT ON TABLE youth_pocs IS
  'Youth education points of contact (0179): zonal reps, branch youth leaders, tutors, mentors, coordinators. Scope resolves through branch/zone denorm columns.';

GRANT SELECT ON youth_pocs TO directus_app;
GRANT INSERT (name, role, person, email, phone, subjects, zone, branch,
              status, notes, created_by, created_at, updated_at)
  ON youth_pocs TO directus_app;
GRANT UPDATE (name, role, person, email, phone, subjects, zone, branch,
              status, notes, updated_at)
  ON youth_pocs TO directus_app;
GRANT DELETE ON youth_pocs TO directus_app;
REVOKE ALL ON youth_pocs FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('youth_pocs', 'contact',
    'Youth education points of contact (0179).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_profiles', 'secondary_class'),
      ('youth_profiles', 'secondary_department'),
      ('youth_profiles', 'checklist'),
      ('exam_results', 'course'),
      ('campus_students', 'school_branch'),
      ('campus_students', 'checkin_date'),
      ('campus_students', 'afcf_handshake_date'),
      ('youth_pocs', 'id'), ('youth_pocs', 'name'), ('youth_pocs', 'role'),
      ('youth_pocs', 'person'), ('youth_pocs', 'email'), ('youth_pocs', 'phone'),
      ('youth_pocs', 'subjects'), ('youth_pocs', 'zone'), ('youth_pocs', 'branch'),
      ('youth_pocs', 'status'), ('youth_pocs', 'notes'),
      ('youth_pocs', 'created_by'), ('youth_pocs', 'created_at'),
      ('youth_pocs', 'updated_at')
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
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT policy, 'youth_pocs', action, permissions, validation, presets, fields
  FROM directus_permissions
  WHERE collection = 'youth_profiles'
  ON CONFLICT DO NOTHING;
END $$;
