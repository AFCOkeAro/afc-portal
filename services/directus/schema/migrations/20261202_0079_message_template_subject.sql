-- 0079: email subject for message_templates (AFC-1327).
--
-- The template registry carried a body but no subject, so an email template
-- could not be previewed or edited as an email. `subject` is nullable for
-- existing WhatsApp/SMS rows and for legacy email rows that relied on the
-- code-side subject. The admin template UI edits it for email templates.
--
-- Directus field metadata is added only where the system schema exists; the
-- scratch database has no directus_fields and the guarded skip is loud.
-- directus_app already holds table-level SELECT on message_templates, so the
-- new column is readable; writes stay on the server/admin token.

ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS subject text;

COMMENT ON COLUMN message_templates.subject IS
  'Optional email subject (AFC-1327). Null for WhatsApp/SMS and legacy email rows.';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE
      'Skipping 0079 Directus field metadata: directus_fields not present (not a Directus database).';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'message_templates' AND field = 'subject'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('message_templates', 'subject', 'input',
       '{"placeholder":"Email subject"}'::jsonb, false, false, 4, 'full',
       'Email subject (AFC-1327). Optional for WhatsApp/SMS.');
  END IF;
END $$;
