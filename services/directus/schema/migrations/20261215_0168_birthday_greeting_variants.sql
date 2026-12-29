-- 0168: birthday WhatsApp greeting variants for rotation (Dec 2026).
--
-- birthday_greeting (pending_provider, no Meta template yet) sends the
-- same line to everyone every year. Meta approves one distinct body per
-- template name, so variety means several approved templates under one
-- rotation_key ('birthday_greeting'); the sender rotates/picks one per
-- recipient (deterministic by person + date) once approved. These four
-- siblings share the original's variables (invitee_name, branch_name) so
-- a single send path drives all of them. All stay pending_provider with
-- provider_template_id NULL until each is submitted to Meta — the portal
-- template gate keeps WhatsApp sends off while unapproved. Idempotent:
-- re-running only fills rows that are missing.

DO $$
DECLARE
  variant RECORD;
BEGIN
  IF to_regclass('public.message_templates') IS NULL THEN
    RETURN;
  END IF;
  FOR variant IN
    SELECT * FROM (VALUES
      ('birthday_greeting_v2', 'Happy birthday, {{invitee_name}}! 🎂 {{branch_name}} is thanking God for you today — may this new year bring you joy, favour and open doors.'),
      ('birthday_greeting_v3', '🎉 Happy birthday {{invitee_name}}! From all of us at {{branch_name}}: we celebrate you and pray this year overflows with grace and new testimonies.'),
      ('birthday_greeting_v4', 'Dear {{invitee_name}}, happy birthday! {{branch_name}} rejoices with you today. Thank you for being part of this family — enjoy your special day.'),
      ('birthday_greeting_v5', 'Happy birthday {{invitee_name}}! 🎈 {{branch_name}} celebrates God''s faithfulness in your life. Wishing you health, peace and answered prayers this year.')
    ) AS v(key, body)
  LOOP
    INSERT INTO message_templates (key, channel, category, rotation_key, approval_status, provider_template_id, body, variables, active)
    SELECT
      variant.key,
      'whatsapp',
      'greeting',
      'birthday_greeting',
      'pending_provider',
      NULL,
      variant.body,
      '["invitee_name", "branch_name"]'::jsonb,
      true
    WHERE NOT EXISTS (
      SELECT 1 FROM message_templates WHERE key = variant.key
    );
  END LOOP;
END $$;
