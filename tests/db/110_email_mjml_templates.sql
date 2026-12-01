-- Suite 110: MJML email templates (AFC-1328, migration 0080).
\i services/directus/schema/migrations/20261202_0080_email_mjml_templates.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='message_templates'
               AND column_name='mjml' AND data_type='text'),
    'email-mjml', '110.1: message_templates.mjml exists');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='message_templates'
               AND column_name='html' AND data_type='text'),
    'email-mjml', '110.1: message_templates.html exists');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE key IN ('ticket_confirmation_email','registration_confirmation_email','member_password_reset_email')
        AND channel='email' AND mjml IS NOT NULL AND btrim(mjml) <> '') = 3,
    'email-mjml', '110.1: the three system email templates carry MJML source');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE key IN ('ticket_confirmation_email','registration_confirmation_email','member_password_reset_email')
        AND subject IS NOT NULL AND btrim(subject) <> '') = 3,
    'email-mjml', '110.1: the three system email templates carry subjects');
END $$;

-- Re-apply is idempotent and must not overwrite operator edits.
\i services/directus/schema/migrations/20261202_0080_email_mjml_templates.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE key IN ('ticket_confirmation_email','registration_confirmation_email','member_password_reset_email')) = 3,
    'email-mjml', '110.2: re-apply keeps exactly three seed rows');
END $$;
