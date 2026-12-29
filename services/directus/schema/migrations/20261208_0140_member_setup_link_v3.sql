-- 0140: member set-password WhatsApp template v3 content.
--
-- The approved template (afc_member_setup_link_v3, UTILITY, en_US) carries
-- the name in the body and the setup link as a URL button:
--   body: "Hello {{1}}, your Apostolic Faith Church member account is
--     ready. Tap Set Password to create your password. The link expires in
--     60 minutes. Your event place is already booked."
--   button: Set Password -> https://afcokearo.org/member/setup?token={{1}}
-- (/member/setup is a thin alias that forwards to /member/reset.)
-- The send path (provisionLogin) passes the first name as the body
-- variable and the reset token as the button variable.
--
-- Guarded to the v3 row: refuses to rewrite a row that Meta has not
-- approved under this provider name.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM message_templates
    WHERE key = 'member_setup_link_wa'
      AND channel = 'whatsapp'
      AND provider_template_id = 'afc_member_setup_link_v3'
  ) THEN
    RAISE NOTICE 'Skipping 20261208_0140: v3 row not present.';
    RETURN;
  END IF;
  UPDATE message_templates
  SET body = 'Hello {{1}}, your Apostolic Faith Church member account is ready. Tap Set Password to create your password. The link expires in 60 minutes. Your event place is already booked.',
      variables = '["first_name"]',
      buttons = '[{"url": "https://afcokearo.org/member/setup?token={{1}}", "text": "Set Password", "type": "URL"}]',
      updated_at = NOW()
  WHERE key = 'member_setup_link_wa'
    AND channel = 'whatsapp';
END $$;
