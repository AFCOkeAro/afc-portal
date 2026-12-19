-- Suite 168: Telegram chat link state columns (0223).
\i services/directus/schema/migrations/20261219_0223_telegram_chat_link_state.sql
\i services/directus/schema/migrations/20261219_0223_telegram_chat_link_state.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='telegram_bot_chats'
        AND column_name='link_code_hash' AND data_type='text'),
    'telegram_chat_link_state', 'link_code_hash column exists');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='telegram_bot_chats'
        AND column_name='link_expires_at' AND data_type='timestamp with time zone'),
    'telegram_chat_link_state', 'link_expires_at column exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.telegram_bot_chats','link_step','UPDATE')
    AND has_column_privilege('directus_app','public.telegram_bot_chats','link_email','UPDATE'),
    'telegram_chat_link_state', 'directus_app can update link state');
END $$;
