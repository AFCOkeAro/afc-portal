-- Rollback for 0121: remove the v6 template row (only while still unapproved)
-- and the attendance-ack columns.

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'event_registrations'
       AND field IN ('attendance_ack_at', 'attendance_ack_via');
  END IF;
END $$;

ALTER TABLE event_registrations DROP COLUMN IF EXISTS attendance_ack_via;
ALTER TABLE event_registrations DROP COLUMN IF EXISTS attendance_ack_at;

DELETE FROM message_templates
 WHERE key = 'ticket_confirmation_wa_v6'
   AND channel = 'whatsapp'
   AND approval_status <> 'approved';
