-- 0267: mentor and POC pairing for campus students and youth candidates
-- (Phase 3 Youth Campus Fellowship gaps). Both are optional people links,
-- set on the campus-care detail page and the youth profile editor.

ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS mentor_person uuid REFERENCES people(id) ON DELETE SET NULL;
ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS poc_person uuid REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE youth_profiles
  ADD COLUMN IF NOT EXISTS mentor_person uuid REFERENCES people(id) ON DELETE SET NULL;
ALTER TABLE youth_profiles
  ADD COLUMN IF NOT EXISTS poc_person uuid REFERENCES people(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS campus_students_mentor_person_idx
  ON campus_students (mentor_person) WHERE mentor_person IS NOT NULL;
CREATE INDEX IF NOT EXISTS campus_students_poc_person_idx
  ON campus_students (poc_person) WHERE poc_person IS NOT NULL;
CREATE INDEX IF NOT EXISTS youth_profiles_mentor_person_idx
  ON youth_profiles (mentor_person) WHERE mentor_person IS NOT NULL;
CREATE INDEX IF NOT EXISTS youth_profiles_poc_person_idx
  ON youth_profiles (poc_person) WHERE poc_person IS NOT NULL;

COMMENT ON COLUMN campus_students.mentor_person IS
  'Mentor paired to this campus student (0267); checklist/admission journey support.';
COMMENT ON COLUMN campus_students.poc_person IS
  'Youth education POC paired to this campus student (0267).';
COMMENT ON COLUMN youth_profiles.mentor_person IS
  'Mentor paired to this youth candidate (0267).';
COMMENT ON COLUMN youth_profiles.poc_person IS
  'Youth education POC paired to this youth candidate (0267).';

GRANT SELECT (mentor_person, poc_person), INSERT (mentor_person, poc_person),
      UPDATE (mentor_person, poc_person)
  ON campus_students TO directus_app;
GRANT SELECT (mentor_person, poc_person), INSERT (mentor_person, poc_person),
      UPDATE (mentor_person, poc_person)
  ON youth_profiles TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, v.field
  FROM (VALUES
    ('campus_students', 'mentor_person'),
    ('campus_students', 'poc_person'),
    ('youth_profiles', 'mentor_person'),
    ('youth_profiles', 'poc_person')
  ) AS v(collection, field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = v.collection AND f.field = v.field
  );
END $$;
