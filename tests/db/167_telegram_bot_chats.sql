-- Suite 167: telegram_bot_chats table + grants (0222).
\i services/directus/schema/migrations/20261219_0222_telegram_bot_chats.sql
\i services/directus/schema/migrations/20261219_0222_telegram_bot_chats.sql
DO $$
DECLARE v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='telegram_bot_chats'
        AND column_name='chat_id' AND data_type='text'),
    'telegram_bot_chats', 'telegram_bot_chats.chat_id exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.telegram_bot_chats','SELECT')
    AND has_table_privilege('directus_app','public.telegram_bot_chats','INSERT')
    AND has_table_privilege('directus_app','public.telegram_bot_chats','UPDATE'),
    'telegram_bot_chats', 'directus_app can read/insert/update bot chats');
  INSERT INTO telegram_bot_chats (chat_id, label, username, last_command)
    VALUES ('-1009999999999', 'Probe Chat', 'probe', '/id')
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT chat_id FROM telegram_bot_chats WHERE id=v_id) = '-1009999999999',
    'telegram_bot_chats', 'chat id stores once');
  DELETE FROM telegram_bot_chats WHERE id=v_id;
END $$;
