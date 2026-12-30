-- 0298: retire excess against a budget category (Dec 2026).
--
-- Settlement rows gain an optional category_key referencing the spend/budget
-- taxonomy so retired excess can be attributed to a budget line in lists and
-- reports. Validation against expense_categories happens in the portal routes.
-- Idempotent. Rollback: rollback/20261230_0298_event_settlement_category.down.sql

ALTER TABLE event_settlements
  ADD COLUMN IF NOT EXISTS category_key text;

COMMENT ON COLUMN event_settlements.category_key IS
  'Optional budget category (expense_categories.key) this excess retirement is recorded against (0298).';

GRANT SELECT (category_key),
      INSERT (category_key),
      UPDATE (category_key)
  ON event_settlements TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'event_settlements', 'category_key'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = 'event_settlements' AND df.field = 'category_key'
  );
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
  SET fields = concat_ws(',', NULLIF(fields, ''), 'category_key')
  WHERE collection = 'event_settlements'
    AND fields IS NOT NULL
    AND fields <> ''
    AND fields <> '*'
    AND fields NOT LIKE '%category_key%';
END $$;
