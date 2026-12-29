-- Reversing 0120 removes the {{team}} placeholder from the two emails.
-- Safe: it only narrows the rendered content, never a control.
UPDATE message_templates
   SET variables = '["name","event_name","event_line","ticket_code","status"]'::jsonb,
       updated_at = now()
 WHERE key = 'ticket_confirmation_email'
   AND channel = 'email'
   AND variables::text LIKE '%team%';

UPDATE message_templates
   SET variables = '["name","event_title","event_line","ticket_code"]'::jsonb,
       updated_at = now()
 WHERE key = 'registration_confirmation_email'
   AND channel = 'email'
   AND variables::text LIKE '%team%';
