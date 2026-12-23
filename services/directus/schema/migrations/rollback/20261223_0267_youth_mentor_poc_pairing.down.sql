-- Rollback for 0267_youth_mentor_poc_pairing.sql (batch 74).
-- Pairings are recorded ministry relationships; refuse while any are set.

DO $$
DECLARE
  v_campus integer := 0;
  v_youth integer := 0;
BEGIN
  IF to_regclass('public.campus_students') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'campus_students'
         AND column_name = 'mentor_person'
     ) THEN
    SELECT count(*) INTO v_campus FROM campus_students
    WHERE mentor_person IS NOT NULL OR poc_person IS NOT NULL;
  END IF;
  IF to_regclass('public.youth_profiles') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'youth_profiles'
         AND column_name = 'mentor_person'
     ) THEN
    SELECT count(*) INTO v_youth FROM youth_profiles
    WHERE mentor_person IS NOT NULL OR poc_person IS NOT NULL;
  END IF;
  IF v_campus > 0 OR v_youth > 0 THEN
    RAISE EXCEPTION
      'refusing to roll back mentor/POC pairing: % campus student row(s) and % youth profile row(s) carry pairings. Clear/export them first.',
      v_campus, v_youth;
  END IF;
END $$;

DROP INDEX IF EXISTS campus_students_mentor_person_idx;
DROP INDEX IF EXISTS campus_students_poc_person_idx;
DROP INDEX IF EXISTS youth_profiles_mentor_person_idx;
DROP INDEX IF EXISTS youth_profiles_poc_person_idx;

ALTER TABLE campus_students
  DROP COLUMN IF EXISTS mentor_person,
  DROP COLUMN IF EXISTS poc_person;
ALTER TABLE youth_profiles
  DROP COLUMN IF EXISTS mentor_person,
  DROP COLUMN IF EXISTS poc_person;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE (collection = 'campus_students' AND field IN ('mentor_person', 'poc_person'))
       OR (collection = 'youth_profiles' AND field IN ('mentor_person', 'poc_person'));
  END IF;
END $$;
