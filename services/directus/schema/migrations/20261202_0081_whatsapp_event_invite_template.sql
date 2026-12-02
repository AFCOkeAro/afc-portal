-- 0081: WhatsApp event-invite template row (AFC-1330 follow-up).
--
-- The provider template `afc_event_invite` is submitted to Meta separately.
-- The row stays pending_provider with no provider id until the template is
-- APPROVED; the public Cloud-invite route refuses a send unless this row is
-- approved AND carries the provider template name. The confirmation page uses
-- the same gate to enable the "Church WhatsApp" option, so an unapproved
-- template can never be used accidentally.
--
-- Body mirrors the submitted template (5 body variables). The variables JSON
-- is the admin/readable mapping; the transport sends positional components.

INSERT INTO message_templates
  (key, channel, category, approval_status, provider_template_id, body, variables, active)
VALUES
  (
    'event_invite_wa',
    'whatsapp',
    'event_invitation',
    'pending_provider',
    NULL,
    'Hello from AFC Oke Aro. {{1}}, {{2}} invited you to {{3}}.

{{4}}
{{5}}

It''s free — no fees. Tap the button to register.

— {{2}}
AFC Oke Aro · Free event',
    '["invitee_name","inviter_name","event_name","event_date","event_location"]'::jsonb,
    true
  )
ON CONFLICT (key) DO NOTHING;
