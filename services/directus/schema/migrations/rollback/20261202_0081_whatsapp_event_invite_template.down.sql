-- Rollback 0081: remove the unapproved event-invite template row.
-- An approved row is live configuration and stays in place with a NOTICE.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM message_templates
     WHERE key = 'event_invite_wa' AND approval_status = 'approved'
  ) THEN
    RAISE NOTICE '0081 down: event_invite_wa is approved and stays in place';
  ELSE
    DELETE FROM message_templates WHERE key = 'event_invite_wa';
  END IF;
END $$;
