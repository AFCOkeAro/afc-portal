-- Rollback for 0118: remove the WhatsApp send marker and return v4 to pending.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'event_registrations'
       AND field = 'ticket_whatsapp_sent_at';
  END IF;
END $$;

ALTER TABLE event_registrations DROP COLUMN IF EXISTS ticket_whatsapp_sent_at;

UPDATE message_templates
   SET approval_status = 'pending_provider',
       updated_at = now()
 WHERE key = 'ticket_confirmation_wa_v4'
   AND channel = 'whatsapp';
