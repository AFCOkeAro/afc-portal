-- 0121: WhatsApp ticket template v6 (7 fields + flyer/invite + channel + attend-ack).
--
-- Owner redesign 2026-12-05: the ticket message carries seven body variables
-- (name, event, date, venue, area, ticket id, team) under the QR image
-- header, plus three buttons:
--   1. URL "Create Flyer & Invite" -> confirmation page with the ticket
--      code suffix (?ref=CODE). That page already hosts the flyer
--      generator AND invite-a-friend, so one button covers both asks.
--   2. URL "Join Channel" -> static WhatsApp Channel link (no variable, so
--      no button component is sent for it).
--   3. Quick reply "I Will Attend" -> tapped payload "ATTEND:<ticket>" is
--      recorded on event_registrations.attendance_ack_at/_via by the
--      WhatsApp webhook (sender-phone fallback when Meta returns the
--      button text instead of the payload).
--
-- State discipline (same as every template row): this row starts at
-- pending_provider with a NULL provider id. It becomes sendable only after
-- the board submits `afc_event_ticket_qr_v6` in WhatsApp Manager AND an
-- operator stamps the provider id (or the webhook flips it on Meta's
-- approval event). Code reads TICKET_WHATSAPP_TEMPLATE_KEY, so v6 takes
-- over the moment it is approved; v5 stays approved as the fallback row.
--
-- The ack columns are intent signals only (best-effort webhook write, never
-- a check-in credential): attendance_ack_at/via record that the registrant
-- tapped "I Will Attend".

INSERT INTO message_templates
  (key, channel, category, approval_status, provider_template_id, body,
   variables, buttons, active)
VALUES (
  'ticket_confirmation_wa_v6',
  'whatsapp',
  'operational',
  'pending_provider',
  NULL,
  'Dear *{{1}}*,

Your registration for *{{2}}* is confirmed.

*Date:* {{3}}
*Location:* {{4}}, _{{5}}_
*Ticket ID:* {{6}}
*Team:* {{7}}

Present this QR code at check-in and bring along clothing that matches your team colour for team bonding.',
  '["first_name","event_name","event_date_time","event_venue","event_area","ticket_code","team_name"]'::jsonb,
  '[
    {"type":"URL","text":"Create Flyer & Invite","url":"https://afcokearo.org/register/confirmation/?ref={{1}}"},
    {"type":"URL","text":"Join Channel","url":"https://whatsapp.com/channel/0029Vb9iQfSDeON5PYuNlb2i"},
    {"type":"QUICK_REPLY","text":"I Will Attend"}
  ]'::jsonb,
  true
)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS attendance_ack_at timestamptz,
  ADD COLUMN IF NOT EXISTS attendance_ack_via text;

COMMENT ON COLUMN event_registrations.attendance_ack_at IS
  'AFC v6 ticket: when the registrant tapped the WhatsApp "I Will Attend" button.';
COMMENT ON COLUMN event_registrations.attendance_ack_via IS
  'AFC v6 ticket: channel that recorded the attendance ack (whatsapp_button).';

GRANT SELECT, INSERT, UPDATE (attendance_ack_at)
  ON event_registrations TO directus_app;
GRANT SELECT, INSERT, UPDATE (attendance_ack_via)
  ON event_registrations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261205_0121 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_registrations' AND field = 'attendance_ack_at'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_registrations', 'attendance_ack_at', 'datetime', '{}'::jsonb,
       true, false, 91, 'half',
       'AFC v6 ticket: when the registrant tapped "I Will Attend".');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_registrations' AND field = 'attendance_ack_via'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_registrations', 'attendance_ack_via', 'input', '{}'::jsonb,
       true, false, 91, 'half',
       'AFC v6 ticket: channel that recorded the attendance ack.');
  END IF;
END $$;
