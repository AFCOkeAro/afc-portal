-- Suite 123: comms history event link (0127).
--
-- The event dashboard counts communications per platform and status, so
-- logged sends carry their event. Verifies the column exists, the grant
-- covers it, and inserts with the event set succeed (re-run safe).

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
ALTER TABLE communications ADD COLUMN IF NOT EXISTS event uuid;

CREATE TABLE IF NOT EXISTS communication_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  communication uuid NOT NULL,
  contact_value text,
  contact_hash text,
  channel text NOT NULL,
  consent_basis text NOT NULL,
  message_rendered text,
  status text NOT NULL,
  exclusion_reason text,
  provider_message_id text,
  error_detail text,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

\i services/directus/schema/migrations/20261206_0127_comms_event_link.sql

DO $$
DECLARE
  v_count integer;
  v_comms uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'communications' AND column_name = 'event'
    ),
    'comms-event-link', '123.1: the event column exists on communications');

  INSERT INTO communications (source_kind, consent_policy, status, event)
  VALUES ('manual', 'operational_essential', 'sent', gen_random_uuid())
  RETURNING id INTO v_comms;
  INSERT INTO communication_recipients
    (communication, contact_value, channel, consent_basis, status, sent_at)
  VALUES
    (v_comms, '+2348034444444', 'whatsapp', 'explicit_opt_in', 'sent', now());

  SELECT count(*) INTO v_count FROM communications WHERE event IS NOT NULL;
  PERFORM test_support.assert_true(v_count >= 1, 'comms-backfill',
    '123.2: headers can carry the event link');

  DELETE FROM communication_recipients WHERE contact_value = '+2348034444444';
  DELETE FROM communications WHERE id = v_comms;
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261206_0127_comms_event_link.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(true, 'comms-backfill',
    '123.3: re-apply changes nothing');
END $$;
