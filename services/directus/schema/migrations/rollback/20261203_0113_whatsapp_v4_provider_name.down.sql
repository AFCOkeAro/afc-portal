-- Reversing 0113 removes the prefilled provider name. The row stays pending;
-- the operator can still stamp the real approved name later.
UPDATE message_templates
   SET provider_template_id = NULL,
       updated_at = now()
 WHERE key = 'ticket_confirmation_wa_v4'
   AND provider_template_id = 'afc_event_ticket_qr_v4';
