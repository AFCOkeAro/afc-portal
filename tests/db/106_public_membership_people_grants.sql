-- Suite 106: public membership people grants (AFC-1296, migration 0076).
--
--   106.1  forward     -- the membership columns are INSERT/UPDATE-able by
--                         directus_app; id/audit columns are not.
--   106.2  rollback    -- the SHIPPED down script revokes exactly the added
--                         grants, then the forward file restores them.
-- ---------------------------------------------------------------------------

-- The runner applies migrations before suites. Re-apply 0076 so this suite is
-- also correct when run in isolation after a rollback.
\i services/directus/schema/migrations/20261130_0076_public_membership_people_grants.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.people', 'email', 'INSERT'),
    'membership-grants', '106.1: directus_app may INSERT people.email');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.people', 'phone', 'INSERT'),
    'membership-grants', '106.1: directus_app may INSERT people.phone');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.people', 'consent_data', 'INSERT'),
    'membership-grants', '106.1: directus_app may INSERT people.consent_data');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.people', 'guardian', 'UPDATE'),
    'membership-grants', '106.1: directus_app may UPDATE people.guardian');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.people', 'membership_status', 'UPDATE'),
    'membership-grants', '106.1: directus_app may UPDATE people.membership_status');

  -- The grant is column-scoped: the identity still cannot mint a row id or
  -- touch safeguarding/audit columns.
  PERFORM test_support.assert_true(
    NOT has_column_privilege('directus_app', 'public.people', 'id', 'INSERT'),
    'membership-grants', '106.1: directus_app may not INSERT people.id');
  PERFORM test_support.assert_true(
    NOT has_column_privilege('directus_app', 'public.people', 'created_at', 'UPDATE'),
    'membership-grants', '106.1: directus_app may not UPDATE people.created_at');

  PERFORM test_support.assert_raises('directus_app',
    $q$INSERT INTO people (id, first_name, last_name) VALUES ('99111111-1111-4111-8111-111111111111', 'Probe', 'Grant')$q$,
    '42501', 'membership-grants', '106.1: INSERT with id is refused');
  PERFORM test_support.assert_raises('directus_app',
    $q$DELETE FROM people WHERE false$q$,
    '42501', 'membership-grants', '106.1: directus_app still has no DELETE on people');
END $$;

-- ---------------------------------------------------------------------------
-- 106.2  ROLLBACK. The SHIPPED down script revokes only the 0076 columns.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/rollback/20261130_0076_public_membership_people_grants.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT has_column_privilege('directus_app', 'public.people', 'email', 'INSERT'),
    'membership-grants', '106.2: after down, INSERT on people.email is gone');
  PERFORM test_support.assert_true(
    NOT has_column_privilege('directus_app', 'public.people', 'guardian', 'UPDATE'),
    'membership-grants', '106.2: after down, UPDATE on people.guardian is gone');
END $$;

\i services/directus/schema/migrations/20261130_0076_public_membership_people_grants.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.people', 'email', 'INSERT'),
    'membership-grants', '106.2: after re-apply, INSERT on people.email is back');
END $$;
