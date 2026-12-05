-- 0119: WhatsApp ticket template v5 (team + flyer/invite + channel).
--
-- Meta approved `afc_event_ticket_qr_v5`. Body (4 variables):
--   Hello {{1}}, your registration for {{2}} is confirmed.
--   Event: {{3}}
--   Reference: {{4}}
--   Present this QR at check-in.
-- Variables: {{1}} first name, {{2}} team ("Name – Colour", e.g. Jasper – Red),
-- {{3}} event name, {{4}} ticket code. Header: QR image (media upload).
-- Buttons:
--   1. URL "Create personalized flyer" -> confirmation page with the ticket
--      code suffix (?ref=CODE). That page already carries the flyer generator
--      AND invite-a-friend, so one button covers both.
--   2. URL "Join WhatsApp Channel" -> static channel link (no variable).
--
-- Sends require a real team: the sender skips with `team_not_assigned` until
-- the Teams tab assigns one, so v5 never goes out with a placeholder team.
-- The ticket email (no team variable) still sends immediately with the QR.

INSERT INTO message_templates
  (key, channel, category, approval_status, provider_template_id, body,
   variables, buttons, active)
VALUES (
  'ticket_confirmation_wa_v5',
  'whatsapp',
  'operational',
  'approved',
  'afc_event_ticket_qr_v5',
  'Hello {{1}}, your registration for {{2}} is confirmed.

Event: {{3}}
Reference: {{4}}

Present this QR at check-in.',
  '["first_name","team","event_name","ticket_code"]'::jsonb,
  '[
    {"type":"URL","text":"Create personalized flyer","url":"https://afcokearo.org/register/confirmation/?ref={{1}}"},
    {"type":"URL","text":"Join WhatsApp Channel","url":"https://whatsapp.com/channel/0029Vb9iQfSDeON5PYuNlb2i"}
  ]'::jsonb,
  true
)
ON CONFLICT (key) DO UPDATE SET
  approval_status = EXCLUDED.approval_status,
  provider_template_id = EXCLUDED.provider_template_id,
  body = EXCLUDED.body,
  variables = EXCLUDED.variables,
  buttons = EXCLUDED.buttons,
  active = EXCLUDED.active,
  updated_at = now();

GRANT SELECT (buttons) ON message_templates TO directus_app;
GRANT INSERT (buttons) ON message_templates TO directus_app;
GRANT UPDATE (buttons) ON message_templates TO directus_app;
