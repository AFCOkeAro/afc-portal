-- Suite 109: message_templates.subject (AFC-1327, migration 0079).
\i services/directus/schema/migrations/20261202_0079_message_template_subject.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1
        FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'message_templates'
         AND column_name = 'subject'
         AND data_type = 'text'
    ),
    'template-subject', '109.1: message_templates.subject is a text column');

  PERFORM test_support.assert_true(
    (SELECT is_nullable FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'message_templates'
        AND column_name = 'subject') = 'YES',
    'template-subject', '109.1: subject is nullable for WhatsApp/SMS rows');
END $$;

\i services/directus/schema/migrations/20261202_0079_message_template_subject.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'message_templates'
         AND column_name = 'subject'
    ),
    'template-subject', '109.2: re-apply is idempotent');
END $$;
