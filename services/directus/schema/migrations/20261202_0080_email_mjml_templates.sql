-- 0080: editable MJML email templates (AFC-1328).
--
-- Adds the MJML source and compiled HTML to the template registry, then seeds
-- the three system emails that were previously hardcoded: ticket delivery,
-- registration confirmation and member password reset. The send paths prefer
-- these rows and fall back to the existing builders if a row is missing or
-- its MJML fails to compile.
--
-- The plain-text `body` remains the fallback text. `subject` was added by 0079.

ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS mjml text;
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS html text;

COMMENT ON COLUMN message_templates.mjml IS
  'Editable MJML source for email templates (AFC-1328). Compiled to html on save/send.';
COMMENT ON COLUMN message_templates.html IS
  'Cached compiled HTML for email templates (AFC-1328).';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE
      'Skipping 0080 Directus field metadata: directus_fields not present (not a Directus database).';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='message_templates' AND field='mjml') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width)
    VALUES ('message_templates','mjml','code','{"language":"xml"}'::jsonb,false,false,6,'full');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='message_templates' AND field='html') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width)
    VALUES ('message_templates','html','code','{"language":"html"}'::jsonb,true,true,7,'full');
  END IF;
END $$;

INSERT INTO message_templates
  (key, channel, category, subject, approval_status, body, variables, mjml, active)
VALUES
(
  'ticket_confirmation_email',
  'email',
  'operational',
  'Your AFC Oke Aro ticket — {{ticket_code}}',
  'approved',
  'Hello {{name}},

Your registration for {{event_name}} is confirmed.

Ticket code: {{ticket_code}}
Status: {{status}}

Show the QR in this email at check-in, or type the ticket code if the camera cannot read it.

AFC Oke Aro',
  '["name","event_name","event_line","ticket_code","status"]'::jsonb,
  $mjml$<mjml>
  <mj-head>
    <mj-title>Your AFC ticket</mj-title>
    <mj-preview>Your ticket is confirmed</mj-preview>
  </mj-head>
  <mj-body background-color="#F3F6FC" width="600px">
    <mj-section background-color="#1A63B4" padding="28px" border-radius="16px 16px 0 0">
      <mj-column>
        <mj-text color="#ffffff" font-size="12px" letter-spacing="2px" text-transform="uppercase">AFC Oke Aro</mj-text>
        <mj-text color="#ffffff" font-size="26px" font-weight="700" line-height="1.2">{{event_name}}</mj-text>
        <mj-text color="#ffffff" font-size="14px">Registration confirmed</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#ffffff" padding="28px" border="1px solid #E8F0FA" border-top="0">
      <mj-column>
        <mj-text font-size="16px">Hi {{name}},</mj-text>
        <mj-text font-size="16px" line-height="1.6">Your registration has been received. Show this QR at the door, or type the ticket code if the camera cannot read it.</mj-text>
        <mj-image src="cid:ticket-qr" width="200px" alt="Ticket QR code" border-radius="12px" />
        <mj-text align="center" font-size="12px" color="#525968">Show this QR at check-in</mj-text>
        <mj-section background-color="#F3F6FC" border-left="5px solid #F5BE00" border-radius="10px" padding="18px 20px">
          <mj-column>
            <mj-text font-size="11px" letter-spacing="1.5px" text-transform="uppercase" color="#525968">Ticket code</mj-text>
            <mj-text font-size="26px" font-weight="700" letter-spacing="2px" font-family="monospace">{{ticket_code}}</mj-text>
            <mj-text font-size="14px" color="#525968">Status: <strong>{{status}}</strong></mj-text>
          </mj-column>
        </mj-section>
        <mj-text font-size="16px" font-weight="700">What next?</mj-text>
        <mj-text font-size="15px" line-height="1.7">1. Save this email or screenshot your ticket code.<br/>2. Bring the QR or the ticket code to check-in.<br/>3. Reply to this email if your details change.</mj-text>
        <mj-text font-size="14px" color="#525968">Need help? Reply to this email or contact <a href="mailto:events@afcokearo.org">events@afcokearo.org</a>.</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#29186B" padding="18px 28px" border-radius="0 0 16px 16px">
      <mj-column><mj-text color="#ffffff" font-size="12px">YDD Lagos North · events@afcokearo.org</mj-text></mj-column>
    </mj-section>
  </mj-body>
</mjml>$mjml$,
  true
),
(
  'registration_confirmation_email',
  'email',
  'operational',
  'Registration confirmed — {{event_title}}',
  'approved',
  'Hello {{name}},

Your registration for {{event_title}} is confirmed.
Event: {{event_line}}
Ticket code: {{ticket_code}}

AFC Oke Aro',
  '["name","event_title","event_line","ticket_code"]'::jsonb,
  $mjml$<mjml>
  <mj-head><mj-title>Registration confirmed</mj-title><mj-preview>Your AFC registration is confirmed</mj-preview></mj-head>
  <mj-body background-color="#F3F6FC" width="600px">
    <mj-section background-color="#1A63B4" padding="28px" border-radius="16px 16px 0 0">
      <mj-column>
        <mj-text color="#ffffff" font-size="12px" letter-spacing="2px" text-transform="uppercase">AFC Oke Aro</mj-text>
        <mj-text color="#ffffff" font-size="26px" font-weight="700" line-height="1.2">{{event_title}}</mj-text>
        <mj-text color="#ffffff" font-size="14px">Registration confirmed</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#ffffff" padding="28px" border="1px solid #E8F0FA" border-top="0">
      <mj-column>
        <mj-text font-size="16px">Hi {{name}},</mj-text>
        <mj-text font-size="16px" line-height="1.6">Your registration is confirmed. Keep this email for your ticket code and event details.</mj-text>
        <mj-section background-color="#F3F6FC" border-left="5px solid #F5BE00" border-radius="10px" padding="18px 20px">
          <mj-column>
            <mj-text font-size="11px" letter-spacing="1.5px" text-transform="uppercase" color="#525968">Event</mj-text>
            <mj-text font-size="15px" line-height="1.6">{{event_line}}</mj-text>
            <mj-text font-size="11px" letter-spacing="1.5px" text-transform="uppercase" color="#525968">Ticket code</mj-text>
            <mj-text font-size="24px" font-weight="700" letter-spacing="2px" font-family="monospace">{{ticket_code}}</mj-text>
          </mj-column>
        </mj-section>
        <mj-text font-size="14px" color="#525968">Need help? Reply to this email or contact <a href="mailto:events@afcokearo.org">events@afcokearo.org</a>.</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#29186B" padding="18px 28px" border-radius="0 0 16px 16px">
      <mj-column><mj-text color="#ffffff" font-size="12px">YDD Lagos North · events@afcokearo.org</mj-text></mj-column>
    </mj-section>
  </mj-body>
</mjml>$mjml$,
  true
),
(
  'member_password_reset_email',
  'email',
  'operational',
  'Set your AFC member password',
  'approved',
  'Hello {{first_name}},

Set the password for your AFC member account with this link (works once, expires in 60 minutes):
{{reset_url}}

If you did not request this, ignore this email.

AFC Oke Aro',
  '["first_name","reset_url"]'::jsonb,
  $mjml$<mjml>
  <mj-head><mj-title>Set your AFC member password</mj-title><mj-preview>Set your member portal password</mj-preview></mj-head>
  <mj-body background-color="#F3F6FC" width="600px">
    <mj-section background-color="#1A63B4" padding="28px" border-radius="16px 16px 0 0">
      <mj-column>
        <mj-text color="#ffffff" font-size="12px" letter-spacing="2px" text-transform="uppercase">AFC Oke Aro</mj-text>
        <mj-text color="#ffffff" font-size="26px" font-weight="700" line-height="1.2">Member portal access</mj-text>
        <mj-text color="#ffffff" font-size="14px">Set your password</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#ffffff" padding="28px" border="1px solid #E8F0FA" border-top="0">
      <mj-column>
        <mj-text font-size="16px">Hi {{first_name}},</mj-text>
        <mj-text font-size="16px" line-height="1.6">Use the button below to set the password for your member account. The link works once and expires in 60 minutes.</mj-text>
        <mj-button href="{{reset_url}}" background-color="#1A63B4" border-radius="10px" font-size="16px" font-weight="600" padding="14px 28px">Set your password</mj-button>
        <mj-text font-size="13px" line-height="1.6" color="#525968">If the button does not work, copy this link:<br/><span style="word-break:break-all">{{reset_url}}</span></mj-text>
        <mj-text font-size="14px" line-height="1.6">If you did not request this, you can ignore this email — nothing changes until the link is used.</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#29186B" padding="18px 28px" border-radius="0 0 16px 16px">
      <mj-column><mj-text color="#ffffff" font-size="12px">YDD Lagos North · events@afcokearo.org</mj-text></mj-column>
    </mj-section>
  </mj-body>
</mjml>$mjml$,
  true
)
ON CONFLICT (key) DO NOTHING;
