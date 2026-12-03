-- 0114: branch attendance kiosk.
--
-- Two things:
--
-- 1. `attendance_counts` gains a `newcomers` category. First-timers were being
--    folded into `visitors`, which made the CSV's newcomer male/female
--    columns impossible to store separately. The check is rebuilt with the
--    extra key; existing rows are untouched.
--
-- 2. `branch_attendance_codes` holds the one-time secret a branch pastor
--    receives on WhatsApp. The plaintext code is never stored: the row keeps
--    a SHA-256 hash, the service date it was issued for, an expiry, and the
--    send/use audit. The public kiosk looks a code up by hash, so a database
--    read does not hand anyone a working link.

ALTER TABLE attendance_counts
  DROP CONSTRAINT IF EXISTS attendance_counts_category_check;
ALTER TABLE attendance_counts
  ADD CONSTRAINT attendance_counts_category_check
  CHECK (category = ANY (ARRAY[
    'children', 'teens', 'adults', 'youth', 'teachers', 'avs', 'secretaries',
    'senior_friends', 'spillover', 'visitors', 'newcomers', 'other'
  ]::text[]));

CREATE TABLE IF NOT EXISTS branch_attendance_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  purpose text NOT NULL DEFAULT 'manual'
    CHECK (purpose IN ('invite', 'reminder', 'manual')),
  service_kind text NOT NULL DEFAULT 'sunday'
    CHECK (service_kind IN ('sunday', 'special')),
  service_date date NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  use_count integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  sent_to text,
  created_by uuid
);

ALTER TABLE branch_attendance_codes
  ADD COLUMN IF NOT EXISTS service_kind text NOT NULL DEFAULT 'sunday'
  CHECK (service_kind IN ('sunday', 'special'));

CREATE INDEX IF NOT EXISTS branch_attendance_codes_branch_date_idx
  ON branch_attendance_codes (branch, service_date);
CREATE INDEX IF NOT EXISTS branch_attendance_codes_expiry_idx
  ON branch_attendance_codes (expires_at);

COMMENT ON TABLE branch_attendance_codes IS
  'Hashed secret codes for the no-login branch attendance kiosk. Plaintext is sent once and never stored.';

GRANT SELECT, INSERT, UPDATE ON branch_attendance_codes TO directus_app;

-- The WhatsApp template the Sunday/Monday reminder uses. It is a provider-side
-- approval like the ticket templates: the row exists now so the sender has a
-- name, but it cannot send until Meta approves it.
INSERT INTO message_templates
  (key, channel, category, approval_status, provider_template_id, body,
   variables, active)
VALUES (
  'branch_attendance_wa',
  'whatsapp',
  'service_reminder',
  'pending_provider',
  'afc_branch_attendance_v1',
  'Hello {{1}}, please record attendance for {{2}} on {{3}}.

Open the kiosk: {{4}}
Secret code: {{5}}',
  '["first_name","branch_name","service_date","link","code"]'::jsonb,
  true
)
ON CONFLICT (key) DO NOTHING;
