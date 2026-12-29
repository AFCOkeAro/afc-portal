-- 0118: activate the approved v4 WhatsApp ticket template and one-send marker.
--
-- The v4 template is approved by Meta (owner 2026-12-05). It carries an
-- image header (QR) and four body variables: first name, event name,
-- event overview (date/venue + team), ticket code. Registration now waits
-- for team assignment before sending it; this marker makes the team send
-- idempotent.
--
-- The old v3 row stays approved for historical/reference sends, but code
-- reads the v4 key.

ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS ticket_whatsapp_sent_at timestamptz;

COMMENT ON COLUMN event_registrations.ticket_whatsapp_sent_at IS
  'AFC-1404: set when the approved v4 team/ticket WhatsApp message is accepted.';

GRANT SELECT, INSERT, UPDATE (ticket_whatsapp_sent_at)
  ON event_registrations TO directus_app;

UPDATE message_templates
   SET approval_status = 'approved',
       provider_template_id = COALESCE(provider_template_id, 'afc_event_ticket_qr_v4'),
       updated_at = now()
 WHERE key = 'ticket_confirmation_wa_v4'
   AND channel = 'whatsapp';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261205_0118 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_registrations' AND field = 'ticket_whatsapp_sent_at'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_registrations', 'ticket_whatsapp_sent_at', 'datetime', '{}'::jsonb,
       true, false, 90, 'half',
       'AFC-1404: when the v4 team/ticket WhatsApp message was accepted.');
  END IF;
END $$;
