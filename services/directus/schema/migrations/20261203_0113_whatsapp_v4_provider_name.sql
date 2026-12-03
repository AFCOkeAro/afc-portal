-- 0113: prefill the v4 provider template name so Meta's approval can match.
--
-- The v4 row (0101) starts pending with a NULL provider_template_id. The
-- WhatsApp webhook matches approval events on `provider_template_id`, so a
-- NULL row could never become `approved` when Meta sent the
-- message_template_status_update — the operator would have to notice and edit
-- the row by hand.
--
-- The name below is the name the template was submitted under (see
-- docs/whatsapp-ticket-template-v4.md). Prefilling it is safe while the row is
-- still pending: sends require approval_status='approved' as well, so this
-- grants no send capability. When Meta approves, the webhook updates the status
-- and the v4 watcher can then read the name and send the test ticket.

UPDATE message_templates
   SET provider_template_id = 'afc_event_ticket_qr_v4',
       updated_at = now()
 WHERE key = 'ticket_confirmation_wa_v4'
   AND channel = 'whatsapp'
   AND (provider_template_id IS NULL OR provider_template_id = '');
