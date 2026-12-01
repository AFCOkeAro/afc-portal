-- Suite 108: WhatsApp ticket/digest template rows (AFC-1307, migration 0078).
\i services/directus/schema/migrations/20261201_0078_whatsapp_ticket_templates.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM message_templates WHERE key = 'ticket_confirmation_wa'
              AND channel = 'whatsapp' AND approval_status = 'pending_provider'
              AND provider_template_id IS NULL),
    'whatsapp-templates', '108.1: ticket template row starts pending with no provider id');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM message_templates WHERE key = 'group_digest_wa'
              AND channel = 'whatsapp' AND approval_status = 'pending_provider'
              AND provider_template_id IS NULL),
    'whatsapp-templates', '108.1: group digest template row starts pending with no provider id');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE key IN ('ticket_confirmation_wa', 'group_digest_wa')) = 2,
    'whatsapp-templates', '108.1: re-apply is idempotent (two rows, no duplicates)');
END $$;

\i services/directus/schema/migrations/rollback/20261201_0078_whatsapp_ticket_templates.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM message_templates
                 WHERE key IN ('ticket_confirmation_wa', 'group_digest_wa')),
    'whatsapp-templates', '108.2: unapproved rows are removed by the rollback');
END $$;

\i services/directus/schema/migrations/20261201_0078_whatsapp_ticket_templates.sql
