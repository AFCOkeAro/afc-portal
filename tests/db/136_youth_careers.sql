\i services/directus/schema/migrations/20261218_0191_youth_careers.sql

DO $$
DECLARE
  v_person uuid;
  v_row uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.youth_career_profiles') IS NOT NULL,
    'youth_careers', 'youth_career_profiles table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.youth_career_profiles', 'SELECT')
    AND has_column_privilege('directus_app', 'public.youth_career_profiles', 'track', 'INSERT')
    AND has_column_privilege('directus_app', 'public.youth_career_profiles', 'business_name', 'UPDATE')
    AND has_table_privilege('directus_app', 'public.youth_career_profiles', 'DELETE'),
    'youth_careers', 'directus_app has career profile grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'youth_career_profiles'
        AND grantee = 'PUBLIC') = 0,
    'youth_careers', 'PUBLIC holds nothing on youth_career_profiles');
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;
  INSERT INTO youth_career_profiles (person, track, career_interest, business_name, business_stage)
    VALUES (v_person, 'both', 'Data analysis', 'Probe Ventures', 'startup') RETURNING id INTO v_row;
  PERFORM test_support.assert_true(
    (SELECT track FROM youth_career_profiles WHERE id = v_row) = 'both',
    'youth_careers', 'career + entrepreneur profile writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_career_profiles (person, track) VALUES (''' || v_person || ''', ''career'')',
    '23505', 'youth_careers', 'one career profile per person');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO youth_career_profiles (person, track) VALUES (gen_random_uuid(), ''career'')',
    '23503', 'youth_careers', 'career profile requires an existing person');
  DELETE FROM youth_career_profiles WHERE id = v_row;
END $$;
