DELETE FROM message_templates
 WHERE key = 'ticket_confirmation_wa_v4'
   AND approval_status <> 'approved';
ALTER TABLE message_templates DROP COLUMN IF EXISTS buttons;
