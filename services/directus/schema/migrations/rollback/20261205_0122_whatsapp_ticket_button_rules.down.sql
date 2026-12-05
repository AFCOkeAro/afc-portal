-- Rollback for 0122: restore the "Join Channel" button on the v6 row
-- (only while still unapproved).

UPDATE message_templates
   SET buttons = '[
     {"type":"URL","text":"Create Flyer & Invite","url":"https://afcokearo.org/register/confirmation/?ref={{1}}"},
     {"type":"URL","text":"Join Channel","url":"https://whatsapp.com/channel/0029Vb9iQfSDeON5PYuNlb2i"},
     {"type":"QUICK_REPLY","text":"I Will Attend"}
   ]'::jsonb,
       updated_at = now()
 WHERE key = 'ticket_confirmation_wa_v6'
   AND channel = 'whatsapp'
   AND approval_status <> 'approved';
