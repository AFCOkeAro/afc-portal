-- Suite 166: every directus_users read policy exposes member_person (0221).
CREATE TABLE IF NOT EXISTS directus_permissions (
  id serial PRIMARY KEY, collection text, action text, fields text, policy uuid
);
DELETE FROM directus_permissions WHERE policy IS NULL;
INSERT INTO directus_permissions (collection, action, fields, policy)
  VALUES
    ('directus_users', 'read', 'id,email,staff_role', '00000000-0000-0000-0000-000000000166'),
    ('directus_users', 'read', 'id,email,member_person', '00000000-0000-0000-0000-000000000167'),
    ('directus_users', 'read', '*', '00000000-0000-0000-0000-000000000168'),
    ('directus_users', 'update', 'id,email', '00000000-0000-0000-0000-000000000169');
\i services/directus/schema/migrations/20261219_0221_staff_login_member_person.sql
\i services/directus/schema/migrations/20261219_0221_staff_login_member_person.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions WHERE policy='00000000-0000-0000-0000-000000000166' AND collection='directus_users' AND action='read') = 'id,email,staff_role,member_person',
    'staff_login_member_person', 'staff read policy gains member_person');
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions WHERE policy='00000000-0000-0000-0000-000000000167' AND collection='directus_users' AND action='read') = 'id,email,member_person',
    'staff_login_member_person', 'member_person is appended once (idempotent)');
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions WHERE policy='00000000-0000-0000-0000-000000000168' AND collection='directus_users' AND action='read') = '*',
    'staff_login_member_person', 'wildcard policy is untouched');
  PERFORM test_support.assert_true(
    (SELECT fields FROM directus_permissions WHERE policy='00000000-0000-0000-0000-000000000169' AND collection='directus_users' AND action='update') = 'id,email',
    'staff_login_member_person', 'non-read actions are untouched');
END $$;
DELETE FROM directus_permissions WHERE policy IN (
  '00000000-0000-0000-0000-000000000166',
  '00000000-0000-0000-0000-000000000167',
  '00000000-0000-0000-0000-000000000168',
  '00000000-0000-0000-0000-000000000169'
);
