-- Suite 173: staff password links can target a Directus user without a person row (0228).
CREATE TABLE IF NOT EXISTS directus_fields (
  collection text NOT NULL,
  field text NOT NULL
);
\i services/directus/schema/migrations/20261219_0228_password_link_user_tokens.sql
\i services/directus/schema/migrations/20261219_0228_password_link_user_tokens.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='member_password_reset_tokens'
        AND column_name='person' AND is_nullable='YES'),
    'password_link_user_tokens', 'member_password_reset_tokens.person is nullable');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='member_password_reset_tokens'
        AND column_name='directus_user'),
    'password_link_user_tokens', 'member_password_reset_tokens.directus_user exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','member_password_reset_tokens','directus_user','UPDATE'),
    'password_link_user_tokens', 'directus_app can update directus_user');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM directus_fields
      WHERE collection='member_password_reset_tokens' AND field='directus_user') = 1,
    'password_link_user_tokens', 'directus_fields entry is idempotent');
END $$;
