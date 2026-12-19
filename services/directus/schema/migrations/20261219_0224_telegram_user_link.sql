-- 0224: Telegram linking for staff logins without a person record (Dec 2026).
--
-- Super admins and some staff accounts exist only in directus_users. Store
-- telegram_chat_id there too and track the link target user id in the bot
-- chat state so /link can verify the email and save the chat id.

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NOT NULL THEN
    ALTER TABLE directus_users ADD COLUMN IF NOT EXISTS telegram_chat_id text;
  END IF;
END $$;

ALTER TABLE telegram_bot_chats
  ADD COLUMN IF NOT EXISTS link_user_id uuid;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    IF to_regclass('public.directus_users') IS NOT NULL THEN
      INSERT INTO directus_fields (collection, field)
      SELECT 'directus_users', 'telegram_chat_id'
      WHERE NOT EXISTS (
        SELECT 1 FROM directus_fields
         WHERE collection = 'directus_users' AND field = 'telegram_chat_id'
      );
    END IF;
    INSERT INTO directus_fields (collection, field)
    SELECT 'telegram_bot_chats', 'link_user_id'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields
       WHERE collection = 'telegram_bot_chats' AND field = 'link_user_id'
    );
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    IF to_regclass('public.directus_users') IS NOT NULL THEN
      EXECUTE 'GRANT SELECT (telegram_chat_id), INSERT (telegram_chat_id), UPDATE (telegram_chat_id) ON directus_users TO directus_app';
    END IF;
    EXECUTE 'GRANT SELECT (link_user_id), INSERT (link_user_id), UPDATE (link_user_id) ON telegram_bot_chats TO directus_app';
  END IF;
END $$;
