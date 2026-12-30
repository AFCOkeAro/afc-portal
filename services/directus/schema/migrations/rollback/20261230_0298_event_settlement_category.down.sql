-- Rollback for 0298_event_settlement_category.sql.

DO $$
BEGIN
  IF to_regclass('public.event_settlements') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM event_settlements WHERE category_key IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'refusing to roll back event_settlements.category_key while settlements carry a category';
  END IF;
END $$;

ALTER TABLE event_settlements DROP COLUMN IF EXISTS category_key;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'event_settlements'
      AND field = 'category_key';
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
    SET fields = ltrim(replace(fields, ',category_key', ''), ',')
    WHERE collection = 'event_settlements'
      AND fields IS NOT NULL
      AND fields LIKE '%category_key%';
  END IF;
END $$;
