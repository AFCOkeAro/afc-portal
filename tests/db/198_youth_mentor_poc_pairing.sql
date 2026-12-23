-- Suite 198: mentor and POC pairing on campus students and youth profiles (0267).

\i services/directus/schema/migrations/20261223_0267_youth_mentor_poc_pairing.sql
\i services/directus/schema/migrations/20261223_0267_youth_mentor_poc_pairing.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
     WHERE table_schema = 'public'
       AND ((table_name = 'campus_students' AND column_name IN ('mentor_person', 'poc_person'))
         OR (table_name = 'youth_profiles' AND column_name IN ('mentor_person', 'poc_person')))) = 4,
    'youth_candidate_mentor_poc', 'mentor_person and poc_person exist on both registers');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'campus_students', 'mentor_person', 'SELECT')
    AND has_column_privilege('directus_app', 'campus_students', 'mentor_person', 'UPDATE')
    AND has_column_privilege('directus_app', 'campus_students', 'poc_person', 'INSERT')
    AND has_column_privilege('directus_app', 'youth_profiles', 'mentor_person', 'SELECT')
    AND has_column_privilege('directus_app', 'youth_profiles', 'poc_person', 'UPDATE'),
    'youth_candidate_mentor_poc', 'directus_app can read and maintain pairing columns');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'campus_students_mentor_person_fkey')
    AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'campus_students_poc_person_fkey')
    AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'youth_profiles_mentor_person_fkey')
    AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'youth_profiles_poc_person_fkey'),
    'youth_candidate_mentor_poc', 'pairing columns reference people with SET NULL');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'campus_students' AND field = 'mentor_person')
    AND EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'campus_students' AND field = 'poc_person')
    AND EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'youth_profiles' AND field = 'mentor_person')
    AND EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'youth_profiles' AND field = 'poc_person'),
    'youth_candidate_mentor_poc', 'Directus field metadata rows existing');
END $$;

\i services/directus/schema/migrations/rollback/20261223_0267_youth_mentor_poc_pairing.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name IN ('mentor_person', 'poc_person')),
    'youth_candidate_mentor_poc', 'rollback removes all pairing columns');
END $$;

\i services/directus/schema/migrations/20261223_0267_youth_mentor_poc_pairing.sql
