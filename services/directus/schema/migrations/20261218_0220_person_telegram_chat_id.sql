-- 0220: pastor Telegram chat id on people + scoped pastor report (Dec 2026).
-- A pastor's Telegram chat id is stored on their person profile; the pastor
-- report resolves each person's branch/zone/area leadership (or their home
-- branch) and sends only that scope's celebrations and statistics.

ALTER TABLE people
  ADD COLUMN IF NOT EXISTS telegram_chat_id text;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'people', 'telegram_chat_id'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields
       WHERE collection = 'people' AND field = 'telegram_chat_id'
    );
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = fields || ',telegram_chat_id'
     WHERE collection = 'people'
       AND action IN ('read', 'create', 'update')
       AND fields IS NOT NULL
       AND fields <> '*'
       AND NOT ('telegram_chat_id' = ANY(string_to_array(fields, ',')));
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    EXECUTE 'GRANT SELECT (telegram_chat_id), INSERT (telegram_chat_id), UPDATE (telegram_chat_id) ON people TO directus_app';
  END IF;
END $$;
