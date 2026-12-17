-- 0189: Event badge print queue + print agents (Dec 2026).
--
-- Badge printing for events uses a small local print agent that polls the
-- portal queue and sends TSPL labels to a thermal label printer (LAN raw
-- TCP 9100 or USB). Phones/tablets and check-in desks only enqueue jobs;
-- the agent serializes and prints them automatically. Agent credentials
-- are stored as SHA-256 hashes only. Idempotent.

CREATE TABLE IF NOT EXISTS event_print_agents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event         uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  label         text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  token_hash    text NOT NULL,
  status        text NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'retired')),
  last_seen_at  timestamptz,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  retired_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS event_print_agents_token_idx
  ON event_print_agents (token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS event_print_agents_active_label_idx
  ON event_print_agents (event, lower(label)) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS event_print_agents_event_idx
  ON event_print_agents (event, status);

CREATE TABLE IF NOT EXISTS event_print_jobs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event            uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  registration     uuid REFERENCES event_registrations(id) ON DELETE SET NULL,
  ticket_code      text NOT NULL,
  participant_name text NOT NULL,
  event_name       text,
  label_size       text NOT NULL DEFAULT '60x40',
  template         text NOT NULL DEFAULT 'badge_qr_name',
  status           text NOT NULL DEFAULT 'queued'
                     CHECK (status IN ('queued', 'printing', 'printed', 'failed', 'cancelled')),
  is_reprint       boolean NOT NULL DEFAULT false,
  attempts         integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error       text,
  source           text NOT NULL DEFAULT 'kiosk'
                     CHECK (source IN ('kiosk', 'staff', 'reprint')),
  agent            uuid REFERENCES event_print_agents(id) ON DELETE SET NULL,
  requested_by     uuid,
  claimed_at       timestamptz,
  printed_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_print_jobs_event_status_idx
  ON event_print_jobs (event, status, created_at);
CREATE INDEX IF NOT EXISTS event_print_jobs_registration_idx
  ON event_print_jobs (registration) WHERE registration IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS event_print_jobs_active_ticket_idx
  ON event_print_jobs (event, ticket_code)
  WHERE status IN ('queued', 'printing');

COMMENT ON TABLE event_print_agents IS
  'Badge print agents for events (0189): local queue poller with one-time bearer token hash.';
COMMENT ON TABLE event_print_jobs IS
  'Badge print queue (0189): one row per badge job; agents claim queued rows and send TSPL labels.';

GRANT SELECT ON event_print_agents TO directus_app;
GRANT INSERT (event, label, token_hash, status, created_by, created_at)
  ON event_print_agents TO directus_app;
GRANT UPDATE (label, status, last_seen_at, retired_at)
  ON event_print_agents TO directus_app;
GRANT SELECT ON event_print_jobs TO directus_app;
GRANT INSERT (event, registration, ticket_code, participant_name, event_name,
              label_size, template, status, is_reprint, attempts, last_error,
              source, requested_by, created_at, updated_at)
  ON event_print_jobs TO directus_app;
GRANT UPDATE (status, attempts, last_error, agent, claimed_at, printed_at,
              updated_at)
  ON event_print_jobs TO directus_app;
REVOKE ALL ON event_print_agents FROM PUBLIC;
REVOKE ALL ON event_print_jobs FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_print_agents', 'printer',
     'Badge print agents for events (0189).', false, false, 'all'),
    ('event_print_jobs', 'list-checks',
     'Event badge print queue (0189).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('event_print_agents', 'id'), ('event_print_agents', 'event'),
      ('event_print_agents', 'label'), ('event_print_agents', 'token_hash'),
      ('event_print_agents', 'status'), ('event_print_agents', 'last_seen_at'),
      ('event_print_agents', 'created_by'), ('event_print_agents', 'created_at'),
      ('event_print_agents', 'retired_at'),
      ('event_print_jobs', 'id'), ('event_print_jobs', 'event'),
      ('event_print_jobs', 'registration'), ('event_print_jobs', 'ticket_code'),
      ('event_print_jobs', 'participant_name'), ('event_print_jobs', 'event_name'),
      ('event_print_jobs', 'label_size'), ('event_print_jobs', 'template'),
      ('event_print_jobs', 'status'), ('event_print_jobs', 'is_reprint'),
      ('event_print_jobs', 'attempts'), ('event_print_jobs', 'last_error'),
      ('event_print_jobs', 'source'), ('event_print_jobs', 'agent'),
      ('event_print_jobs', 'requested_by'), ('event_print_jobs', 'claimed_at'),
      ('event_print_jobs', 'printed_at'), ('event_print_jobs', 'created_at'),
      ('event_print_jobs', 'updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
