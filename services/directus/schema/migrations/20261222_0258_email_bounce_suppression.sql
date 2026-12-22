-- 0258: email bounce suppression flags (Dec 2026).
--
-- Bounce notifications in the events@ mailbox are polled and recorded:
-- a hard bounce flags the person's email as bounced and adds the address to
-- communication_suppressions so no future send reaches it. Inbox-full
-- (mailbox quota) and transient delay notices are NOT flagged/suppressed.
-- email_bounce_events is the dedupe/audit log keyed by the bounce message id.

ALTER TABLE people
  ADD COLUMN IF NOT EXISTS email_bounced boolean NOT NULL DEFAULT false;
ALTER TABLE people ADD COLUMN IF NOT EXISTS email_bounced_at timestamptz;
ALTER TABLE people ADD COLUMN IF NOT EXISTS email_bounce_type text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS email_bounce_code text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS email_bounce_reason text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS email_bounce_address text;

ALTER TABLE people DROP CONSTRAINT IF EXISTS people_email_bounce_type_check;
ALTER TABLE people
  ADD CONSTRAINT people_email_bounce_type_check
  CHECK (
    email_bounce_type IS NULL
    OR email_bounce_type IN ('hard', 'mailbox_full', 'soft')
  );

GRANT SELECT (email_bounced, email_bounced_at, email_bounce_type,
              email_bounce_code, email_bounce_reason, email_bounce_address),
      INSERT (email_bounced, email_bounced_at, email_bounce_type,
              email_bounce_code, email_bounce_reason, email_bounce_address),
      UPDATE (email_bounced, email_bounced_at, email_bounce_type,
              email_bounce_code, email_bounce_reason, email_bounce_address)
  ON people TO directus_app;

CREATE TABLE IF NOT EXISTS email_bounce_events (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_key         text NOT NULL UNIQUE CHECK (btrim(message_key) <> ''),
  recipient_email     text,
  bounce_type         text NOT NULL
                        CHECK (bounce_type IN ('hard', 'mailbox_full', 'soft')),
  should_suppress     boolean NOT NULL DEFAULT false,
  smtp_code           text,
  reason              text,
  matched_person      uuid,
  matched_people      integer NOT NULL DEFAULT 0 CHECK (matched_people >= 0),
  suppression_created boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE email_bounce_events IS
  'Dedupe/audit log of processed email bounce notifications (0258); message_key is the bounce Message-ID or content hash.';

CREATE INDEX IF NOT EXISTS email_bounce_events_recipient_idx
  ON email_bounce_events (recipient_email)
  WHERE recipient_email IS NOT NULL;

GRANT SELECT, INSERT ON email_bounce_events TO directus_app;
REVOKE ALL ON email_bounce_events FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = fields || ',email_bounced,email_bounced_at,email_bounce_type,email_bounce_code,email_bounce_reason,email_bounce_address'
     WHERE collection = 'people'
       AND fields IS NOT NULL
       AND fields <> '*'
       AND NOT ('email_bounced' = ANY(string_to_array(fields, ',')));
  END IF;

  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, v.field
  FROM (VALUES
    ('people', 'email_bounced'),
    ('people', 'email_bounced_at'),
    ('people', 'email_bounce_type'),
    ('people', 'email_bounce_code'),
    ('people', 'email_bounce_reason'),
    ('people', 'email_bounce_address'),
    ('email_bounce_events', 'id'),
    ('email_bounce_events', 'message_key'),
    ('email_bounce_events', 'recipient_email'),
    ('email_bounce_events', 'bounce_type'),
    ('email_bounce_events', 'should_suppress'),
    ('email_bounce_events', 'smtp_code'),
    ('email_bounce_events', 'reason'),
    ('email_bounce_events', 'matched_person'),
    ('email_bounce_events', 'matched_people'),
    ('email_bounce_events', 'suppression_created'),
    ('email_bounce_events', 'created_at')
  ) AS v(collection, field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = v.collection AND f.field = v.field
  );

  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
    VALUES ('email_bounce_events', 'mail-warning',
            'Email bounce notifications processed from the Failed Message mailbox (0258).',
            false, false, 'all')
    ON CONFLICT (collection) DO NOTHING;
  END IF;
END $$;
