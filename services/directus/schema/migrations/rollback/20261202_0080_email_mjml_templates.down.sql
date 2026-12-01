-- Rollback 0080: remove the MJML/HTML columns and metadata. The seeded rows
-- stay as body-only email templates; dropping the rows would destroy operator
-- edits, so only the new columns are removed.

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'message_templates' AND field IN ('mjml', 'html');
  END IF;
END $$;

ALTER TABLE message_templates DROP COLUMN IF EXISTS html;
ALTER TABLE message_templates DROP COLUMN IF EXISTS mjml;
