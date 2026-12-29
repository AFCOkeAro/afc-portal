-- 0223: Telegram chat link state for verified email-in-chat linking (Dec 2026).
--
-- /link asks for the person's email, sends a 6-digit code to that email and
-- stores only its HMAC hash (plus expiry) until the user replies with the code.
-- Then people.telegram_chat_id is set for that chat and state is cleared.

ALTER TABLE telegram_bot_chats
  ADD COLUMN IF NOT EXISTS link_step text,
  ADD COLUMN IF NOT EXISTS link_email text,
  ADD COLUMN IF NOT EXISTS link_person_id uuid,
  ADD COLUMN IF NOT EXISTS link_code_hash text,
  ADD COLUMN IF NOT EXISTS link_expires_at timestamptz;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'telegram_bot_chats', v.field
    FROM (VALUES
      ('link_step'), ('link_email'), ('link_person_id'),
      ('link_code_hash'), ('link_expires_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
       WHERE f.collection = 'telegram_bot_chats' AND f.field = v.field
    );
  END IF;
END $$;
