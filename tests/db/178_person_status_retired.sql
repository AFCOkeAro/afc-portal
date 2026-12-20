-- Suite 178: Retired person status (0234) and idempotent constraint widening.
\i services/directus/schema/migrations/20261220_0234_person_status_retired.sql
\i services/directus/schema/migrations/20261220_0234_person_status_retired.sql
DO $$
DECLARE
  v_person uuid := '11111111-1111-4111-8111-111111117801'::uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.people'::regclass
        AND conname = 'people_status_check'
        AND pg_get_constraintdef(oid) LIKE '%retired%'),
    'person_status_retired', 'people_status_check allows retired');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.people'::regclass
        AND conname = 'people_status_lifecycle_check'
        AND pg_get_constraintdef(oid) LIKE '%retired%'),
    'person_status_retired', 'people_status_lifecycle_check allows retired');
  INSERT INTO people (id, status) VALUES (v_person, 'active')
    ON CONFLICT (id) DO NOTHING;
  UPDATE people SET status = 'retired' WHERE id = v_person;
  PERFORM test_support.assert_true(
    (SELECT status FROM people WHERE id = v_person) = 'retired',
    'person_status_retired', 'a person can be marked retired');
  UPDATE people SET status = 'active' WHERE id = v_person;
  PERFORM test_support.assert_true(
    (SELECT status FROM people WHERE id = v_person) = 'active',
    'person_status_retired', 'the probe person is restored to active');
END $$;
