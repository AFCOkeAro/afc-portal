-- Suite 169: Telegram user chat id and link target column (0224).
CREATE TABLE IF NOT EXISTS directus_users (
  id uuid PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS directus_fields (
  collection text NOT NULL,
  field text NOT NULL
);
\i services/directus/schema/migrations/20261219_0224_telegram_user_link.sql
\i services/directus/schema/migrations/20261219_0224_telegram_user_link.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='directus_users'
        AND column_name='telegram_chat_id' AND data_type='text'),
    'telegram_user_link', 'directus_users.telegram_chat_id column exists');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='telegram_bot_chats'
        AND column_name='link_user_id' AND data_type='uuid'),
    'telegram_user_link', 'telegram_bot_chats.link_user_id column exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','directus_users','telegram_chat_id','UPDATE'),
    'telegram_user_link', 'directus_app can update directus_users.telegram_chat_id');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','telegram_bot_chats','link_user_id','UPDATE'),
    'telegram_user_link', 'directus_app can update link_user_id');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM directus_fields WHERE collection='directus_users' AND field='telegram_chat_id') = 1,
    'telegram_user_link', 'directus_fields entry is idempotent');
END $$;
DROP TABLE IF EXISTS directus_fields;
DROP TABLE IF EXISTS directus_users;
