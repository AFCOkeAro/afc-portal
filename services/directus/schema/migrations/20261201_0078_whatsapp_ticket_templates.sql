-- 0078: WhatsApp ticket + group-digest template rows (AFC-1307).
--
-- The transport reads message_templates with the server token and refuses a
-- send unless approval_status = 'approved' AND provider_template_id is a
-- non-blank string. These rows start at pending_provider with no provider id,
-- so the gate is closed until Meta approves the templates and an operator
-- stamps the provider id. That is deliberate: an env variable alone is not a
-- template approval.
--
-- Body text is the board-facing package (AFC-1307 comment 2026-12-01). The
-- provider id is intentionally NULL; the CHECK constraint permits that only
-- while the status is not 'approved'.
--
-- Rollback removes only rows that are still unapproved; an approved row is
-- live configuration and is left in place with a NOTICE.

INSERT INTO message_templates
  (key, channel, category, approval_status, provider_template_id, body, variables, active)
VALUES
  (
    'ticket_confirmation_wa',
    'whatsapp',
    'operational',
    'pending_provider',
    NULL,
    'Hello {{1}}, your registration for {{2}} is confirmed.

Event: {{3}}
Ticket code: {{4}}

Present this code or QR at check-in.',
    '["first_name","event_name","event_line","ticket_code","qr_link"]'::jsonb,
    true
  ),
  (
    'group_digest_wa',
    'whatsapp',
    'operational',
    'pending_provider',
    NULL,
    '{{1}}',
    '["digest"]'::jsonb,
    true
  )
ON CONFLICT (key) DO NOTHING;
