\i services/directus/schema/migrations/20261218_0194_youth_careers_pbj.sql

DO $$
DECLARE
  v_person uuid;
  v_row uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='youth_career_profiles'
               AND column_name='pbj_category')
    AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='youth_career_profiles'
                   AND column_name='open_to_mentor'),
    'youth_careers', 'PBJ-Care columns exist');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.youth_career_profiles','pbj_category','UPDATE')
    AND has_column_privilege('directus_app','public.youth_career_profiles','pbj_registered','INSERT'),
    'youth_careers', 'directus_app has PBJ-Care grants');
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;
  INSERT INTO youth_career_profiles
    (person, track, pbj_category, pbj_registered, open_to_mentor, pbj_notes)
  VALUES (v_person, 'career', 'job_seeker', true, true, 'Wants CV review')
  RETURNING id INTO v_row;
  PERFORM test_support.assert_true(
    (SELECT pbj_category FROM youth_career_profiles WHERE id = v_row) = 'job_seeker'
    AND (SELECT open_to_mentor FROM youth_career_profiles WHERE id = v_row),
    'youth_careers', 'PBJ-Care fields write');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE youth_career_profiles SET pbj_category = ''teleported'' WHERE id = ''' || v_row || '''',
    '23514', 'youth_careers', 'unknown PBJ category refused');
  DELETE FROM youth_career_profiles WHERE id = v_row;
END $$;
