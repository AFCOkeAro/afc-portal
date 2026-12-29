-- 0194: PBJ-Care fields on youth career profiles (Dec 2026).
-- The PBJ-Care initiative (Professionals, Business Owners & Job Seekers)
-- registers youth as professional, business owner or job seeker and can
-- also flag members willing to mentor others. Idempotent.

ALTER TABLE youth_career_profiles
  ADD COLUMN IF NOT EXISTS pbj_category text
    CHECK (pbj_category IS NULL OR pbj_category IN
      ('professional', 'business_owner', 'job_seeker')),
  ADD COLUMN IF NOT EXISTS pbj_registered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS open_to_mentor boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pbj_notes text;

CREATE INDEX IF NOT EXISTS youth_career_profiles_pbj_category_idx
  ON youth_career_profiles (pbj_category);

GRANT SELECT (pbj_category, pbj_registered, open_to_mentor, pbj_notes),
      INSERT (pbj_category, pbj_registered, open_to_mentor, pbj_notes),
      UPDATE (pbj_category, pbj_registered, open_to_mentor, pbj_notes)
  ON youth_career_profiles TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, v.field
  FROM (VALUES
    ('youth_career_profiles', 'pbj_category'),
    ('youth_career_profiles', 'pbj_registered'),
    ('youth_career_profiles', 'open_to_mentor'),
    ('youth_career_profiles', 'pbj_notes')
  ) AS v(collection, field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = v.collection AND f.field = v.field
  );
END $$;
