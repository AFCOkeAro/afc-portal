-- Suite 117: WhatsApp ticket template v5 (0119).
\i services/directus/schema/migrations/20261205_0119_whatsapp_ticket_template_v5.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM message_templates
       WHERE key = 'ticket_confirmation_wa_v5'
         AND channel = 'whatsapp'
         AND approval_status = 'approved'
         AND provider_template_id = 'afc_event_ticket_qr_v5'
    ),
    'whatsapp-v5', '117.1: the v5 row is approved with the v5 provider name');
  PERFORM test_support.assert_equals(
    (SELECT variables::text FROM message_templates WHERE key = 'ticket_confirmation_wa_v5'),
    '["first_name", "team", "event_name", "ticket_code"]', 'whatsapp-v5',
    '117.2: v5 carries first_name, team, event_name, ticket_code in order');
  PERFORM test_support.assert_true(
    (SELECT jsonb_array_length(buttons) FROM message_templates
      WHERE key = 'ticket_confirmation_wa_v5') = 2,
    'whatsapp-v5', '117.3: v5 carries the flyer button and the channel button');
END
$$;
