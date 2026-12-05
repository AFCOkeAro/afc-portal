-- 0120: name the team in the ticket + confirmation emails.
--
-- Registrations are now assigned to a team at create time
-- (apps/web/server/utils/immediate-team.ts), so the ticket email and the
-- immediate confirmation can name the team at once instead of going out
-- without it. The Teams tab stays the manual override.
--
-- Idempotent: each UPDATE only fires when the {{team}} placeholder is absent.

-- Ticket email: variables.
UPDATE message_templates
   SET variables = '["name","event_name","event_line","ticket_code","status","team"]'::jsonb,
       updated_at = now()
 WHERE key = 'ticket_confirmation_email'
   AND channel = 'email'
   AND NOT (variables::text LIKE '%team%');

-- Ticket email: plain-text body.
UPDATE message_templates
   SET body = replace(body,
       'Status: {{status}}',
       'Status: {{status}}' || chr(10) || chr(10) || 'Team: {{team}}'),
       updated_at = now()
 WHERE key = 'ticket_confirmation_email'
   AND channel = 'email'
   AND body NOT LIKE '%{{team}}%';

-- Ticket email: MJML (compiled to html on save/send).
UPDATE message_templates
   SET mjml = replace(mjml,
       '<mj-text font-size="14px" color="#525968">Status: <strong>{{status}}</strong></mj-text>',
       '<mj-text font-size="14px" color="#525968">Status: <strong>{{status}}</strong></mj-text>' ||
       '<mj-text font-size="16px">Team: <strong>{{team}}</strong></mj-text>'),
       updated_at = now()
 WHERE key = 'ticket_confirmation_email'
   AND channel = 'email'
   AND mjml NOT LIKE '%{{team}}%';

-- Immediate confirmation email: variables.
UPDATE message_templates
   SET variables = '["name","event_title","event_line","ticket_code","team"]'::jsonb,
       updated_at = now()
 WHERE key = 'registration_confirmation_email'
   AND channel = 'email'
   AND NOT (variables::text LIKE '%team%');

-- Immediate confirmation email: plain-text body.
UPDATE message_templates
   SET body = replace(body,
       'Ticket code: {{ticket_code}}',
       'Ticket code: {{ticket_code}}' || chr(10) || 'Team: {{team}}'),
       updated_at = now()
 WHERE key = 'registration_confirmation_email'
   AND channel = 'email'
   AND body NOT LIKE '%{{team}}%';

-- Immediate confirmation email: MJML.
UPDATE message_templates
   SET mjml = replace(mjml,
       '<mj-text font-size="24px" font-weight="700" letter-spacing="2px" font-family="monospace">{{ticket_code}}</mj-text>',
       '<mj-text font-size="24px" font-weight="700" letter-spacing="2px" font-family="monospace">{{ticket_code}}</mj-text>' ||
       '<mj-text font-size="11px" letter-spacing="1.5px" text-transform="uppercase" color="#525968">Team</mj-text>' ||
       '<mj-text font-size="18px" font-weight="700">{{team}}</mj-text>'),
       updated_at = now()
 WHERE key = 'registration_confirmation_email'
   AND channel = 'email'
   AND mjml NOT LIKE '%{{team}}%';
