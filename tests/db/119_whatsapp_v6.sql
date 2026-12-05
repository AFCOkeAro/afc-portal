-- Suite 119: WhatsApp ticket template v6 (0121).
\i services/directus/schema/migrations/20261205_0121_whatsapp_ticket_template_v6.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM message_templates
       WHERE key = 'ticket_confirmation_wa_v6'
         AND channel = 'whatsapp'
         AND approval_status = 'pending_provider'
         AND provider_template_id IS NULL
    ),
    'whatsapp-v6', '119.1: the v6 row starts pending with no provider id (gate closed until Meta approves)');
  PERFORM test_support.assert_equals(
    (SELECT variables::text FROM message_templates WHERE key = 'ticket_confirmation_wa_v6'),
    '["first_name", "event_name", "event_date_time", "event_venue", "event_area", "ticket_code", "team_name"]', 'whatsapp-v6',
    '119.2: v6 carries the seven redesign variables in order');
  PERFORM test_support.assert_true(
    (SELECT jsonb_array_length(buttons) FROM message_templates
      WHERE key = 'ticket_confirmation_wa_v6') = 3,
    'whatsapp-v6', '119.3: v6 carries the flyer button, the rules button and the attend-ack button');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE key = 'ticket_confirmation_wa_v6'
        AND buttons @> '[{"type":"QUICK_REPLY","text":"I Will Attend"}]') = 1,
    'whatsapp-v6', '119.4: v6 carries the "I Will Attend" quick reply');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_name = 'event_registrations'
        AND column_name IN ('attendance_ack_at', 'attendance_ack_via')) = 2,
    'whatsapp-v6', '119.5: the attendance-ack columns exist');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE channel = 'whatsapp' AND approval_status = 'approved') = 2,
    'whatsapp-v6', '119.6: v6 stays pending — still exactly the v4 + v5 approved rows');
END
$$;

-- 0122 applies on top: the channel link Meta disallows becomes Rules & Guidelines.
\i services/directus/schema/migrations/20261205_0122_whatsapp_ticket_button_rules.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE key = 'ticket_confirmation_wa_v6'
        AND buttons @> '[{"type":"URL","text":"Rules and Guidelines","url":"https://afc.afcokearo.org/rules-and-guidelines"}]') = 1,
    'whatsapp-v6', '119.7: button 2 is Rules and Guidelines on the portal page');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM message_templates
      WHERE key = 'ticket_confirmation_wa_v6'
        AND buttons::text LIKE '%whatsapp.com/channel%') = 0,
    'whatsapp-v6', '119.8: no whatsapp.com channel link remains on v6');
END
$$;
