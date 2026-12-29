-- 111: the membership writer can store the profile address and WhatsApp consent.
--
-- Regression pin for the AFC-1355 follow-up: the public membership route writes
-- people.address and inserts a consent_records row through directus_app. The
-- column/table grants are the database half of that path.

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'people', 'address', 'INSERT'),
    'membership-grants', 'directus_app may INSERT people.address');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'people', 'address', 'UPDATE'),
    'membership-grants', 'directus_app may UPDATE people.address');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'consent_records', 'INSERT'),
    'membership-grants', 'directus_app may INSERT consent_records');
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'consent_records', 'DELETE'),
    'membership-grants', 'directus_app still has no DELETE on consent_records');
END $$;
