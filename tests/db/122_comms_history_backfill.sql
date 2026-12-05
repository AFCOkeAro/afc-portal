-- Suite 122: comms history backfill (0126).
--
-- The backfill turns ticket send markers into history rows: one header +
-- recipient row per marked send, mirroring the live writer shape. Failed
-- sends were never recorded anywhere and cannot be reconstructed.
--
-- Self-contained: suites share one database but no fixtures, so this file
-- ensures every column it touches (CREATE/ADD COLUMN IF NOT EXISTS) and
-- uses only sentinel rows it creates and deletes itself.

CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text,
  slug text,
  start_at timestamptz,
  end_at timestamptz
);

CREATE TABLE IF NOT EXISTS event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event uuid NOT NULL DEFAULT gen_random_uuid(),
  email text,
  phone text,
  branch uuid
);
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS branch uuid;
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS ticket_email_sent_at timestamptz;
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS ticket_whatsapp_sent_at timestamptz;

CREATE TABLE IF NOT EXISTS communications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_kind text NOT NULL DEFAULT 'manual',
  campaign uuid,
  campaign_step uuid,
  campaign_run uuid,
  event_invite uuid,
  consent_policy text,
  branch uuid,
  status text NOT NULL DEFAULT 'queued',
  estimated_cost numeric(12,2),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS communication_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  communication uuid,
  contact_value text,
  contact_hash text,
  channel text NOT NULL DEFAULT 'whatsapp',
  consent_basis text NOT NULL DEFAULT 'explicit_opt_in',
  message_rendered text,
  status text NOT NULL DEFAULT 'sent',
  exclusion_reason text,
  provider_message_id text,
  error_detail text,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  v_event uuid;
BEGIN
  -- Sentinel rows only; never touch other suites' data.
  DELETE FROM communication_recipients
   WHERE contact_value IN ('ada@example.org', '+2348032222222', 'nobody@example.org', '+2348033333333');
  DELETE FROM event_registrations
   WHERE email IN ('ada@example.org', 'blessing@example.org', 'nobody@example.org');
  DELETE FROM events WHERE slug = 'suite-122-probe';

  INSERT INTO events (title, slug, start_at, end_at)
  VALUES ('Suite 122 Probe', 'suite-122-probe', now(), now())
  RETURNING id INTO v_event;

  INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, registration_status, email, phone, ticket_email_sent_at, ticket_whatsapp_sent_at)
  VALUES
    (v_event, 'Ada', 'Suite', 'confirmed', 'ada@example.org', '+2348031111111', '2026-12-01T09:00:00+00'::timestamptz, NULL),
    (v_event, 'Blessing', 'Suite', 'confirmed', 'blessing@example.org', '+2348032222222', NULL, '2026-12-02T10:00:00+00'::timestamptz),
    (v_event, 'Nobody', 'Suite', 'confirmed', 'nobody@example.org', '+2348033333333', NULL, NULL);
END $$;

\i services/directus/schema/migrations/20261205_0126_comms_history_backfill.sql

DO $$
DECLARE
  v_headers integer;
  v_rows integer;
BEGIN
  SELECT count(*) INTO v_headers FROM communications c
   WHERE EXISTS (
     SELECT 1 FROM communication_recipients r
      WHERE r.communication = c.id
        AND r.contact_value IN ('ada@example.org', '+2348032222222')
   );
  PERFORM test_support.assert_true(v_headers = 2, 'comms-backfill',
    '122.1: one header per marked send (email + WhatsApp), none for the unmarked row');
  SELECT count(*) INTO v_rows FROM communication_recipients
   WHERE contact_value IN ('ada@example.org', '+2348032222222');
  PERFORM test_support.assert_true(v_rows = 2, 'comms-backfill',
    '122.2: one recipient row per marked send');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM communication_recipients
       WHERE channel = 'email'
         AND contact_value = 'ada@example.org'
         AND consent_basis = 'legitimate_interest'
         AND status = 'sent'
         AND message_rendered = 'ticket_confirmation_email'
         AND sent_at = '2026-12-01T09:00:00+00'::timestamptz
    ),
    'comms-backfill', '122.3: the email row carries the marker facts');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM communication_recipients
       WHERE channel = 'whatsapp'
         AND contact_value = '+2348032222222'
         AND consent_basis = 'explicit_opt_in'
         AND status = 'sent'
         AND message_rendered = 'ticket_confirmation_wa'
         AND sent_at = '2026-12-02T10:00:00+00'::timestamptz
    ),
    'comms-backfill', '122.4: the WhatsApp row carries the marker facts');
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM communication_recipients
       WHERE contact_value IN ('nobody@example.org', '+2348033333333')
    ),
    'comms-backfill', '122.5: rows without a marker are not invented');
END $$;

-- Re-apply: the guard skips every already-logged send.
\i services/directus/schema/migrations/20261205_0126_comms_history_backfill.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM communication_recipients
      WHERE contact_value IN ('ada@example.org', '+2348032222222')) = 2, 'comms-backfill',
    '122.6: re-apply changes nothing');
END $$;

-- Cleanup: sentinel rows and their headers only.
DO $$
BEGIN
  DELETE FROM communications WHERE id IN (
    SELECT DISTINCT communication FROM communication_recipients
     WHERE contact_value IN ('ada@example.org', '+2348032222222', 'nobody@example.org', '+2348033333333')
  );
  DELETE FROM communication_recipients
   WHERE contact_value IN ('ada@example.org', '+2348032222222', 'nobody@example.org', '+2348033333333');
  DELETE FROM event_registrations
   WHERE email IN ('ada@example.org', 'blessing@example.org', 'nobody@example.org');
  DELETE FROM events WHERE slug = 'suite-122-probe';
END $$;
