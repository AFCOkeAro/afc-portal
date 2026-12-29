\i services/directus/schema/migrations/20261218_0215_people_household_insert_grant.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.people', 'household', 'INSERT')
    AND has_column_privilege('directus_app', 'public.people', 'household_role', 'INSERT'),
    'people_household_insert', 'directus_app can insert people.household and household_role');
END $$;
