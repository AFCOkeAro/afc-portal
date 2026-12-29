-- 0126: backfill the communication history from ticket send markers.
--
-- The history writer (comms history UI) only logs sends from its deploy
-- onward, so tickets emailed or WhatsApped before then would never appear.
-- event_registrations carries per-send markers (ticket_email_sent_at since
-- 0074, ticket_whatsapp_sent_at since 0118), stamped only on accepted
-- sends — failed sends were never recorded anywhere and cannot be
-- reconstructed, which the history UI states honestly by showing only
-- what the store knows.
--
-- One communications header + recipient row per marked send, mirroring the
-- live writer shape (source_kind manual, operational_essential). Email is
-- recorded as legitimate_interest (transactional receipt); WhatsApp as
-- explicit_opt_in (the send gate requires the opt-in at send time).
-- Re-runnable: rows matching an existing (channel, contact, sent_at) send
-- are skipped, so a second apply changes nothing.

DO $$
DECLARE
  r record;
  v_comms uuid;
BEGIN
  IF to_regclass('public.communications') IS NULL
     OR to_regclass('public.communication_recipients') IS NULL
     OR to_regclass('public.event_registrations') IS NULL THEN
    RAISE NOTICE 'Skipping 20261205_0126 comms backfill: required tables not present.';
    RETURN;
  END IF;

  -- Ticket emails accepted before logging existed.
  FOR r IN
    SELECT id, email, ticket_email_sent_at AS sent_at, branch
      FROM event_registrations
     WHERE ticket_email_sent_at IS NOT NULL
       AND email IS NOT NULL AND btrim(email) <> ''
  LOOP
    IF EXISTS (
      SELECT 1 FROM communication_recipients
       WHERE channel = 'email'
         AND contact_value = r.email
         AND sent_at = r.sent_at
    ) THEN
      CONTINUE;
    END IF;
    INSERT INTO communications (source_kind, consent_policy, status, branch)
    VALUES ('manual', 'operational_essential', 'sent', r.branch)
    RETURNING id INTO v_comms;
    INSERT INTO communication_recipients
      (communication, contact_value, channel, consent_basis, message_rendered,
       status, provider_message_id, error_detail, sent_at)
    VALUES
      (v_comms, r.email, 'email', 'legitimate_interest', 'ticket_confirmation_email',
       'sent', NULL, NULL, r.sent_at);
  END LOOP;

  -- Ticket WhatsApp messages accepted before logging existed.
  FOR r IN
    SELECT id, phone, ticket_whatsapp_sent_at AS sent_at, branch
      FROM event_registrations
     WHERE ticket_whatsapp_sent_at IS NOT NULL
       AND phone IS NOT NULL AND btrim(phone) <> ''
  LOOP
    IF EXISTS (
      SELECT 1 FROM communication_recipients
       WHERE channel = 'whatsapp'
         AND contact_value = r.phone
         AND sent_at = r.sent_at
    ) THEN
      CONTINUE;
    END IF;
    INSERT INTO communications (source_kind, consent_policy, status, branch)
    VALUES ('manual', 'operational_essential', 'sent', r.branch)
    RETURNING id INTO v_comms;
    INSERT INTO communication_recipients
      (communication, contact_value, channel, consent_basis, message_rendered,
       status, provider_message_id, error_detail, sent_at)
    VALUES
      (v_comms, r.phone, 'whatsapp', 'explicit_opt_in', 'ticket_confirmation_wa',
       'sent', NULL, NULL, r.sent_at);
  END LOOP;
END $$;
