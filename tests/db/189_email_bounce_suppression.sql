-- Suite 189: email bounce suppression flags and bounce event log (0258).
\i services/directus/schema/migrations/20261222_0258_email_bounce_suppression.sql
\i services/directus/schema/migrations/20261222_0258_email_bounce_suppression.sql

DO $$
DECLARE
  v_person uuid;
  v_event uuid;
BEGIN
  INSERT INTO people (id, first_name, last_name, email)
  VALUES ('18900000-0000-4000-8000-000000000001', 'Bounce', 'Probe', 'bounce-probe@example.com')
  RETURNING id INTO v_person;

  PERFORM test_support.assert_true(
    (SELECT email_bounced IS FALSE FROM people WHERE id = v_person),
    'email_bounce_suppression', 'email_bounced defaults to false');

  UPDATE people
     SET email_bounced = true,
         email_bounced_at = now(),
         email_bounce_type = 'hard',
         email_bounce_code = '550',
         email_bounce_reason = 'Mailbox does not exist',
         email_bounce_address = 'bounce-probe@example.com'
   WHERE id = v_person;

  PERFORM test_support.assert_true(
    (SELECT email_bounced AND email_bounced_at IS NOT NULL
            AND email_bounce_type = 'hard' AND email_bounce_address = 'bounce-probe@example.com'
       FROM people WHERE id = v_person),
    'email_bounce_suppression', 'person bounce flag and details persist');

  PERFORM test_support.assert_raises(
    NULL,
    format($q$UPDATE people SET email_bounce_type = 'teleporter' WHERE id = %L$q$, v_person),
    '23514', 'email_bounce_suppression', 'unknown bounce type is rejected');

  INSERT INTO email_bounce_events
    (message_key, recipient_email, bounce_type, should_suppress, smtp_code, reason, matched_person)
  VALUES
    ('probe-message-id@example.com', 'bounce-probe@example.com', 'hard', true,
     '550', 'Mailbox does not exist', v_person)
  RETURNING id INTO v_event;

  PERFORM test_support.assert_raises(
    NULL,
    $q$INSERT INTO email_bounce_events (message_key, recipient_email, bounce_type)
       VALUES ('probe-message-id@example.com', 'x@example.com', 'hard')$q$,
    '23505', 'email_bounce_suppression', 'bounce event message_key is unique');

  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.email_bounce_events', 'INSERT')
    AND has_column_privilege('directus_app', 'people', 'email_bounced', 'UPDATE'),
    'email_bounce_suppression', 'directus_app can log bounces and update the flag');

  DELETE FROM email_bounce_events WHERE id = v_event;
  PERFORM test_support.as_role(
    'directus_migrator',
    format('DELETE FROM people WHERE id = %L', v_person)
  );
  PERFORM test_support.as_role(NULL, 'SELECT 1');
END $$;
