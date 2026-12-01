-- Rollback 0078: remove the unapproved WhatsApp template rows.
-- An approved row is live configuration; leave it and say so.
DO $$
DECLARE
  v_key text;
BEGIN
  FOREACH v_key IN ARRAY ARRAY['ticket_confirmation_wa', 'group_digest_wa'] LOOP
    IF EXISTS (
      SELECT 1 FROM message_templates
       WHERE key = v_key AND approval_status = 'approved'
    ) THEN
      RAISE NOTICE '0078 down: % is approved and stays in place', v_key;
    ELSE
      DELETE FROM message_templates WHERE key = v_key;
    END IF;
  END LOOP;
END $$;
