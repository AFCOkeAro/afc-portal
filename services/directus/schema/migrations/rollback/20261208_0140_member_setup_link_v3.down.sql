-- Down 0140: restore the pre-v3 draft content of member_setup_link_wa.
DO $$
BEGIN
  UPDATE message_templates
  SET body = 'Hello {{1}}, your Apostolic Faith Church member account is ready. Set your password here: {{2}} The link expires in 60 minutes. Your event place is already booked. Sign in to manage it.',
      variables = '["first_name", "setup_url"]',
      buttons = '[]',
      updated_at = NOW()
  WHERE key = 'member_setup_link_wa'
    AND channel = 'whatsapp';
END $$;
