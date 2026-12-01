-- Rollback 0079: drop the email subject column and its Directus metadata.
-- The column is additive and carries no send state; dropping it loses only
-- the subject values, which can be re-entered in the template UI.

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'message_templates' AND field = 'subject';
  END IF;
END $$;

ALTER TABLE message_templates DROP COLUMN IF EXISTS subject;
