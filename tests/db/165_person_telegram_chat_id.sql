-- Suite 165: people.telegram_chat_id (0220).
\i services/directus/schema/migrations/20261218_0220_person_telegram_chat_id.sql
\i services/directus/schema/migrations/20261218_0220_person_telegram_chat_id.sql
DO $$
DECLARE v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='people'
        AND column_name='telegram_chat_id' AND data_type='text'),
    'person_telegram_chat_id', 'people.telegram_chat_id exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.people','telegram_chat_id','SELECT')
    AND has_column_privilege('directus_app','public.people','telegram_chat_id','UPDATE'),
    'person_telegram_chat_id', 'directus_app can read/update the chat id');
  INSERT INTO people (first_name, last_name, telegram_chat_id)
    VALUES ('Telegram', 'Probe', '-1001234567890') RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT telegram_chat_id FROM people WHERE id=v_id) = '-1001234567890',
    'person_telegram_chat_id', 'chat id stores on the person profile');
END $$;
