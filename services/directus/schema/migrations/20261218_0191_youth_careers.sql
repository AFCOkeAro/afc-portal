-- 0191: Youth careers & entrepreneurship records (Dec 2026).
--
-- One profile per person tracking post-graduation career pathways and
-- entrepreneurship: interest/industry/employer/role/skills, CV/mentorship
-- needs, business name/sector/stage/registration/funding needs, mentor and
-- notes. Scoped by person branch/zone; idempotent.

CREATE TABLE IF NOT EXISTS youth_career_profiles (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person              uuid NOT NULL UNIQUE REFERENCES people(id) ON DELETE CASCADE,
  track               text NOT NULL DEFAULT 'career'
                        CHECK (track IN ('career', 'entrepreneur', 'both')),
  career_interest     text,
  industry            text,
  employer            text,
  job_title           text,
  skills              text,
  mentorship_needed   boolean NOT NULL DEFAULT false,
  cv_ready            boolean NOT NULL DEFAULT false,
  business_name       text,
  business_sector     text,
  business_stage      text CHECK (business_stage IS NULL OR business_stage IN
                        ('idea', 'startup', 'growing', 'established')),
  business_registered boolean NOT NULL DEFAULT false,
  funding_needs       text,
  mentor_name         text,
  notes               text,
  status              text NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'inactive')),
  branch              uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone                uuid REFERENCES zones(id) ON DELETE SET NULL,
  created_by          uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youth_career_profiles_person_idx
  ON youth_career_profiles (person);
CREATE INDEX IF NOT EXISTS youth_career_profiles_branch_idx
  ON youth_career_profiles (branch);
CREATE INDEX IF NOT EXISTS youth_career_profiles_zone_idx
  ON youth_career_profiles (zone);
CREATE INDEX IF NOT EXISTS youth_career_profiles_track_idx
  ON youth_career_profiles (track);

COMMENT ON TABLE youth_career_profiles IS
  'Youth career pathways and entrepreneurship profiles (0191), linked 1-1 to people.';

GRANT SELECT ON youth_career_profiles TO directus_app;
GRANT INSERT (person, track, career_interest, industry, employer, job_title, skills,
              mentorship_needed, cv_ready, business_name, business_sector,
              business_stage, business_registered, funding_needs, mentor_name, notes,
              status, branch, zone, created_by, created_at, updated_at)
  ON youth_career_profiles TO directus_app;
GRANT UPDATE (track, career_interest, industry, employer, job_title, skills,
              mentorship_needed, cv_ready, business_name, business_sector,
              business_stage, business_registered, funding_needs, mentor_name, notes,
              status, branch, zone, updated_at)
  ON youth_career_profiles TO directus_app;
GRANT DELETE ON youth_career_profiles TO directus_app;
REVOKE ALL ON youth_career_profiles FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('youth_career_profiles', 'briefcase',
     'Youth careers and entrepreneurship profiles (0191).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_career_profiles', 'id'), ('youth_career_profiles', 'person'),
      ('youth_career_profiles', 'track'), ('youth_career_profiles', 'career_interest'),
      ('youth_career_profiles', 'industry'), ('youth_career_profiles', 'employer'),
      ('youth_career_profiles', 'job_title'), ('youth_career_profiles', 'skills'),
      ('youth_career_profiles', 'mentorship_needed'), ('youth_career_profiles', 'cv_ready'),
      ('youth_career_profiles', 'business_name'), ('youth_career_profiles', 'business_sector'),
      ('youth_career_profiles', 'business_stage'), ('youth_career_profiles', 'business_registered'),
      ('youth_career_profiles', 'funding_needs'), ('youth_career_profiles', 'mentor_name'),
      ('youth_career_profiles', 'notes'), ('youth_career_profiles', 'status'),
      ('youth_career_profiles', 'branch'), ('youth_career_profiles', 'zone'),
      ('youth_career_profiles', 'created_by'), ('youth_career_profiles', 'created_at'),
      ('youth_career_profiles', 'updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
