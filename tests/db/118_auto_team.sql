-- Suite 118: immediate team assignment (0120) + ticket/confirmation team token.
\i services/directus/schema/migrations/20261206_0120_ticket_email_team.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT variables::text FROM message_templates
      WHERE key = 'ticket_confirmation_email' AND channel = 'email') LIKE '%team%',
    'auto-team', '118.1: the ticket email declares the team variable');
  PERFORM test_support.assert_true(
    (SELECT body FROM message_templates
      WHERE key = 'ticket_confirmation_email' AND channel = 'email') LIKE '%{{team}}%',
    'auto-team', '118.2: the ticket email body names the team');
  PERFORM test_support.assert_true(
    (SELECT mjml FROM message_templates
      WHERE key = 'ticket_confirmation_email' AND channel = 'email') LIKE '%{{team}}%',
    'auto-team', '118.3: the ticket email MJML names the team');
  PERFORM test_support.assert_true(
    (SELECT variables::text FROM message_templates
      WHERE key = 'registration_confirmation_email' AND channel = 'email') LIKE '%team%',
    'auto-team', '118.4: the confirmation email declares the team variable');
END
$$;
