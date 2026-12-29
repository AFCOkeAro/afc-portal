-- 0222: Telegram bot chat register (Dec 2026).
--
-- The bot webhook stores chats that message the bot so admins can copy a
-- person's Telegram chat id from the portal, and the bot can reply with the
-- chat id on /start or /id. One row per Telegram chat; last_command is the
-- last bot command received (never message text).

CREATE TABLE IF NOT EXISTS telegram_bot_chats (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id      text NOT NULL UNIQUE,
  label        text,
  username     text,
  last_command text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE telegram_bot_chats IS
  'Telegram bot chats that messaged the bot (0222), for profile chat-id discovery.';
GRANT SELECT, INSERT, UPDATE ON telegram_bot_chats TO directus_app;
REVOKE ALL ON telegram_bot_chats FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('telegram_bot_chats', 'send',
     'Telegram bot chats that messaged the bot (0222).', true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'telegram_bot_chats', v.field
    FROM (VALUES
      ('id'), ('chat_id'), ('label'), ('username'), ('last_command'),
      ('created_at'), ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
       WHERE f.collection = 'telegram_bot_chats' AND f.field = v.field
    );
  END IF;
END $$;
