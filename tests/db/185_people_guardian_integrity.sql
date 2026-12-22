-- Suite 185: guardian integrity trigger and household-role repair (0254).
\i services/directus/schema/migrations/20261222_0254_people_guardian_integrity.sql
\i services/directus/schema/migrations/20261222_0254_people_guardian_integrity.sql

INSERT INTO households (id, name, status) VALUES
  ('18500000-0000-4000-8000-000000000010', 'Guardian same surname probe', 'active'),
  ('18500000-0000-4000-8000-000000000011', 'Guardian different surname probe', 'active');

INSERT INTO people (id, first_name, last_name, date_of_birth, status, is_minor, household, household_role)
VALUES
  ('18500000-0000-4000-8000-000000000001', 'Ada', 'Okafor', DATE '1985-01-01', 'active', false,
   '18500000-0000-4000-8000-000000000010', 'head_of_household'),
  ('18500000-0000-4000-8000-000000000002', 'Bola', 'Adeyemi', DATE '1986-02-01', 'active', false,
   '18500000-0000-4000-8000-000000000011', 'head_of_household'),
  ('18500000-0000-4000-8000-000000000004', 'Teen', 'Guardian', DATE '2010-03-01', 'active', true, NULL, NULL),
  ('18500000-0000-4000-8000-000000000005', 'Old', 'Archived', DATE '1970-04-01', 'archived', false, NULL, NULL);

INSERT INTO people (id, first_name, last_name, date_of_birth, status, is_minor, guardian, household, household_role)
VALUES
  ('18500000-0000-4000-8000-000000000003', 'Child', 'Okafor', DATE '2015-05-01', 'active', true,
   '18500000-0000-4000-8000-000000000001', '18500000-0000-4000-8000-000000000010', 'child'),
  ('18500000-0000-4000-8000-000000000006', 'Tolu', 'Bamidele', DATE '2016-06-01', 'active', true,
   '18500000-0000-4000-8000-000000000002', '18500000-0000-4000-8000-000000000011', 'child');

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_trigger
       WHERE tgrelid = 'public.people'::regclass
         AND tgname = 'people_guardian_integrity_check'
         AND NOT tgisinternal
    ),
    'guardian_integrity', 'people guardian integrity trigger exists');

  PERFORM test_support.assert_raises(
    NULL,
    $q$UPDATE people SET guardian = '18500000-0000-4000-8000-000000000003'
        WHERE id = '18500000-0000-4000-8000-000000000003'$q$,
    '23514', 'guardian_integrity', 'rejects a self guardian');

  PERFORM test_support.assert_raises(
    NULL,
    $q$UPDATE people SET guardian = '18500000-0000-4000-8000-000000000004'
        WHERE id = '18500000-0000-4000-8000-000000000003'$q$,
    '23514', 'guardian_integrity', 'rejects a minor guardian');

  PERFORM test_support.assert_raises(
    NULL,
    $q$UPDATE people SET guardian = '18500000-0000-4000-8000-000000000005'
        WHERE id = '18500000-0000-4000-8000-000000000003'$q$,
    '23514', 'guardian_integrity', 'rejects an archived guardian');

  PERFORM test_support.assert_raises(
    NULL,
    $q$UPDATE people SET guardian = 'not-a-person-uuid'
        WHERE id = '18500000-0000-4000-8000-000000000003'$q$,
    '23514', 'guardian_integrity', 'rejects a non-UUID guardian value');

  PERFORM test_support.assert_raises(
    NULL,
    $q$UPDATE people SET guardian = '18500000-0000-4000-8000-000000000099'
        WHERE id = '18500000-0000-4000-8000-000000000003'$q$,
    '23514', 'guardian_integrity', 'rejects a missing guardian record');

  PERFORM test_support.assert_not_raises(
    NULL,
    $q$UPDATE people SET guardian = '18500000-0000-4000-8000-000000000001'
        WHERE id = '18500000-0000-4000-8000-000000000003'$q$,
    'guardian_integrity', 'accepts an active adult guardian');
END $$;

-- Create a two-record guardian cycle (each update alone is valid), then
-- assert the closing update is refused by the recursive chain check.
UPDATE people SET guardian = '18500000-0000-4000-8000-000000000002'
 WHERE id = '18500000-0000-4000-8000-000000000001';

DO $$
BEGIN
  PERFORM test_support.assert_raises(
    NULL,
    $q$UPDATE people SET guardian = '18500000-0000-4000-8000-000000000001'
        WHERE id = '18500000-0000-4000-8000-000000000002'$q$,
    '23514', 'guardian_integrity', 'rejects a circular guardian chain');
END $$;

UPDATE people SET guardian = NULL
 WHERE id = '18500000-0000-4000-8000-000000000001';

-- Re-apply the migration to exercise the role repair: the child whose surname
-- differs from the guardian (same household) becomes a relative, while the
-- same-surname child stays a child.
\i services/directus/schema/migrations/20261222_0254_people_guardian_integrity.sql

DO $$
BEGIN
  PERFORM test_support.assert_equals(
    (SELECT household_role FROM people WHERE id = '18500000-0000-4000-8000-000000000003'),
    'child', 'guardian_integrity', 'same-surname guardian child stays child');
  PERFORM test_support.assert_equals(
    (SELECT household_role FROM people WHERE id = '18500000-0000-4000-8000-000000000006'),
    'relative', 'guardian_integrity', 'different-surname guardian child becomes relative');

  PERFORM test_support.as_role(
    'directus_migrator',
    $q$DELETE FROM people WHERE id IN (
      '18500000-0000-4000-8000-000000000001',
      '18500000-0000-4000-8000-000000000002',
      '18500000-0000-4000-8000-000000000003',
      '18500000-0000-4000-8000-000000000004',
      '18500000-0000-4000-8000-000000000005',
      '18500000-0000-4000-8000-000000000006'
    )$q$
  );
  PERFORM test_support.as_role(NULL, 'SELECT 1');
  DELETE FROM households WHERE id IN (
    '18500000-0000-4000-8000-000000000010',
    '18500000-0000-4000-8000-000000000011'
  );
END $$;
