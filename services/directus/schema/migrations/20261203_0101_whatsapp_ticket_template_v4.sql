-- 0101: prepare the richer WhatsApp ticket template.
--
-- The live provider template (`afc_event_ticket_qr_v3`) is approved with one
-- image header and one body variable. The board asked for the event overview,
-- a flyer button, an invite button and a WhatsApp Channel button. Those are
-- provider-side template changes: the row below is the local definition, in
-- pending_provider until Meta approves the new template and an operator stamps
-- its provider id.
--
-- `buttons` records the intended button metadata so the operator has one
-- source of truth when submitting the template; it is not read by the sender
-- until the key is switched deliberately.

ALTER TABLE message_templates
  ADD COLUMN IF NOT EXISTS buttons jsonb NOT NULL DEFAULT '[]';

INSERT INTO message_templates
  (key, channel, category, approval_status, provider_template_id, body,
   variables, buttons, active)
VALUES (
  'ticket_confirmation_wa_v4',
  'whatsapp',
  'operational',
  'pending_provider',
  NULL,
  'Hello {{1}}, you are registered for {{2}}.

{{3}}

Ticket code: {{4}}
Present this code or the QR above at check-in.',
  '["first_name","event_name","event_overview","ticket_code"]'::jsonb,
  '[
    {"type":"URL","text":"Create your flyer","url":"https://afcokearo.org/register/confirmation/?event={{1}}"},
    {"type":"URL","text":"Invite a friend","url":"https://afcokearo.org/ystc26"},
    {"type":"URL","text":"WhatsApp Channel","url":"https://whatsapp.com/channel/{{1}}"}
  ]'::jsonb,
  true
)
ON CONFLICT (key) DO NOTHING;

GRANT SELECT (buttons) ON message_templates TO directus_app;
GRANT INSERT (buttons) ON message_templates TO directus_app;
GRANT UPDATE (buttons) ON message_templates TO directus_app;
